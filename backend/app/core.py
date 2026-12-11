"""Cross-cutting services: typed settings, audit log, notifications."""
from __future__ import annotations

import contextvars
import json
import logging
from decimal import Decimal
from typing import Any

from .db import Db
from .errors import ApiError
from .security import AuthUser

log = logging.getLogger(__name__)
request_ip: contextvars.ContextVar[str | None] = contextvars.ContextVar("request_ip", default=None)


def jdefault(o):
    if isinstance(o, Decimal):
        return float(o)
    return str(o)


# ================================================================== settings
BOYCOTT_CATEGORIES = ("BDS_PRIORITY", "BDS_ORGANIC", "PRESSURE_TARGET", "GRASSROOTS", "COMMUNITY_REPORTED", "UNVERIFIED")
MANAGER_KEYS = {"pricing.min_discount_pct", "pricing.max_discount_pct", "pricing.discount_step_pct",
                "pricing.candidate_days", "pricing.waste_penalty_weight"}


def _between(lo: float, hi: float):
    def check(v: str) -> bool:
        try:
            return lo <= float(v) <= hi
        except ValueError:
            return False
    return check


VALIDATORS = {
    "boycott.restricted_categories": lambda v: v == "" or all(x.strip() in BOYCOTT_CATEGORIES for x in v.split(",")),
    "boycott.block_under_review": lambda v: v in ("true", "false"),
    "boycott.fuzzy_threshold": _between(0.5, 1.0),
    "expiry.critical_days": _between(0, 60),
    "expiry.soon_days": _between(1, 120),
    "pricing.candidate_days": _between(1, 120),
    "pricing.min_discount_pct": _between(0, 90),
    "pricing.max_discount_pct": _between(1, 95),
    "pricing.discount_step_pct": _between(1, 25),
    "pricing.cost_floor_margin_pct": _between(-50, 200),
    "pricing.waste_penalty_weight": _between(0, 5),
    "competitor.stale_hours": _between(1, 720),
    "competitor.expired_days": _between(1, 365),
    "competitor.change_alert_pct": _between(1, 100),
    "pricing.floor_step": _between(0, 5),
    "pricing.time_slots": lambda v: all(len(x.split("-")) == 2 and all(y.strip().isdigit() for y in x.split("-"))
                                        for x in v.split(",") if x.strip()),
    "store.latitude": _between(-90, 90),
    "store.longitude": _between(-180, 180),
    "weather.enabled": lambda v: v in ("true", "false"),
    "discount.engine_enabled": lambda v: v in ("true", "false"),
    "discount.window_days": _between(1, 120),
    "discount.stock_adjust_pct": _between(0, 30),
    "discount.overstock_ratio": _between(1, 20),
    "discount.max_pct": _between(1, 95),
    "general.store_name": lambda v: 0 < len(v.strip()) <= 80,
    "general.currency": lambda v: v in ("AZN", "USD", "EUR", "TRY", "GBP", "RUB"),
    "inventory.default_reorder_level": _between(0, 100000),
}


class Settings:
    """Values from app_settings, read once per Settings instance (i.e. per request)."""

    def __init__(self, db: Db):
        self.db = db
        self._cache = {r["setting_key"]: r["setting_value"] for r in db.all("SELECT setting_key, setting_value FROM app_settings")}

    def get(self, key: str) -> str:
        if key not in self._cache:
            raise RuntimeError(f"Missing setting {key}")
        return self._cache[key]

    def int(self, key: str) -> int:
        return int(round(float(self.get(key))))

    def float(self, key: str) -> float:
        return float(self.get(key))

    def bool(self, key: str) -> bool:
        return self.get(key).lower() == "true"

    def restricted_categories(self) -> set[str]:
        return {x.strip() for x in self.get("boycott.restricted_categories").split(",") if x.strip()}


def list_settings(db: Db) -> list[dict]:
    return [{"key": r["setting_key"], "value": r["setting_value"], "description": r["description"],
             "updatedAt": r["updated_at"]} for r in db.all(
        "SELECT setting_key, setting_value, description, updated_at FROM app_settings ORDER BY setting_key")]


def update_setting(db: Db, key: str, value: str, actor: AuthUser) -> dict:
    row = db.one("SELECT setting_value FROM app_settings WHERE setting_key = %(k)s", {"k": key})
    if row is None:
        raise ApiError.not_found("Setting")
    v = (value or "").strip()
    check = VALIDATORS.get(key)
    if check is None or not check(v):
        raise ApiError.bad("INVALID_SETTING", f"Invalid value for {key}")
    s = Settings(db)
    if (key == "pricing.min_discount_pct" and float(v) > s.float("pricing.max_discount_pct")) or \
            (key == "pricing.max_discount_pct" and float(v) < s.float("pricing.min_discount_pct")):
        raise ApiError.bad("INVALID_SETTING", "Minimum discount must not exceed maximum discount")
    db.exec("""UPDATE app_settings SET setting_value = %(v)s, updated_at = now(), updated_by = %(u)s
               WHERE setting_key = %(k)s""", {"v": v, "u": actor.id, "k": key})
    audit(db, actor, "SETTING_UPDATED", "SETTING", key, {"old": row["setting_value"], "new": v})
    if key.startswith("boycott."):
        from .boycott import reevaluate_all
        reevaluate_all(db)
    if key.startswith(("discount.", "boycott.", "pricing.floor_step", "pricing.cost_floor_margin_pct")):
        from . import discounts
        discounts.run(db, "SETTINGS", actor)
    return next(x for x in list_settings(db) if x["key"] == key)


# ================================================================== audit
def audit(db: Db, actor: AuthUser | None, action: str, entity_type: str | None = None, entity_id: Any = None,
          details: dict | None = None, *, user_id: int | None = None, email: str | None = None) -> None:
    db.exec("""INSERT INTO audit_logs (user_id, user_email, action, entity_type, entity_id, details, ip_address)
               VALUES (%(uid)s, %(email)s, %(a)s, %(t)s, %(id)s, %(d)s, %(ip)s)""", {
        "uid": actor.id if actor else user_id, "email": actor.email if actor else email, "a": action,
        "t": entity_type, "id": None if entity_id is None else str(entity_id),
        "d": None if details is None else json.dumps(details, default=jdefault), "ip": request_ip.get()})


# ================================================================== notifications
def notify(db: Db, type_: str, severity: str, role: str | None, product_id: int | None, title_en: str,
           title_az: str, message_en: str, message_az: str, dedupe_key: str | None = None) -> None:
    """Stores a bilingual notification for a role (None = everyone); dedupe_key raises it only once."""
    def cut(s: str, n: int) -> str:
        return s if len(s) <= n else s[: n - 1] + "…"
    db.exec("""INSERT INTO notifications (type, severity, target_role, product_id, title_en, title_az,
                  message_en, message_az, dedupe_key)
               VALUES (%(t)s, %(s)s, %(r)s, %(p)s, %(te)s, %(ta)s, %(me)s, %(ma)s, %(k)s)
               ON CONFLICT (dedupe_key) DO NOTHING""", {
        "t": type_, "s": severity, "r": role, "p": product_id, "te": cut(title_en, 200),
        "ta": cut(title_az, 200), "me": cut(message_en, 1000), "ma": cut(message_az, 1000), "k": dedupe_key})


def _visible_roles(role: str) -> list[str]:
    return ["ADMIN", "MANAGER", "STAFF"]  # equal roles: everyone sees every notification


_VISIBLE = """(n.user_id = %(uid)s OR (n.user_id IS NULL AND (n.target_role IS NULL OR n.target_role = ANY(%(roles)s))))"""


def list_notifications(db: Db, user: AuthUser, unread_only: bool, limit: int) -> list[dict]:
    return db.all(f"""
        SELECT n.id, n.type, n.severity, n.product_id AS "productId", n.title_en AS "titleEn",
               n.title_az AS "titleAz", n.message_en AS "messageEn", n.message_az AS "messageAz",
               n.created_at AS "createdAt", (r.notification_id IS NOT NULL) AS read
        FROM notifications n
        LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_id = %(uid)s
        WHERE {_VISIBLE} {"AND r.notification_id IS NULL" if unread_only else ""}
        ORDER BY n.created_at DESC LIMIT %(lim)s""",
                  {"uid": user.id, "roles": _visible_roles(user.role), "lim": max(1, min(limit, 200))})


def unread_count(db: Db, user: AuthUser) -> int:
    return db.val(f"""SELECT count(*) FROM notifications n
        LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_id = %(uid)s
        WHERE r.notification_id IS NULL AND {_VISIBLE}""", {"uid": user.id, "roles": _visible_roles(user.role)})


def mark_read(db: Db, user: AuthUser, notification_id: int | None = None) -> None:
    if notification_id is not None:
        db.exec("""INSERT INTO notification_reads (notification_id, user_id) SELECT id, %(uid)s FROM notifications
                   WHERE id = %(id)s ON CONFLICT DO NOTHING""", {"uid": user.id, "id": notification_id})
    else:
        db.exec(f"""INSERT INTO notification_reads (notification_id, user_id)
                    SELECT n.id, %(uid)s FROM notifications n WHERE {_VISIBLE} ON CONFLICT DO NOTHING""",
                {"uid": user.id, "roles": _visible_roles(user.role)})
