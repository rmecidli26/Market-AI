"""Market AI unified discount engine.

For every active discount group:

1. Eligible products = active, not on a boycott list (RESTRICTED / FLAGGED, or UNDER_REVIEW while that is blocked),
   with sellable (non-expired) stock. Boycott and expired stock are excluded first - they always keep the original price.
2. Nearest eligible expiration date = earliest expiry among the eligible products' sellable batches, inside
   ``discount.window_days``. No such batch -> the group has no discount.
3. ONE percentage for the whole group from the tier rules (days left until that nearest date).
4. Optional stock adjustment - also group level: if the group's sellable stock is more than
   ``discount.overstock_ratio`` x the units it is expected to sell until that date (from recorded sales),
   add ``discount.stock_adjust_pct`` points. Never per product.
5. Limits: at most ``discount.max_pct``; and never below cost for ANY product of the group: the group percentage
   is lowered until every eligible product stays at or above cost x (1 + margin) + floor step.
6. Every eligible product gets exactly that percentage of its ORIGINAL price (no stacking, no duplicates).
   Products whose price was set by the group but are no longer eligible go back to the original price.
7. Every change is written to discount_history (+ price_history), the decision is stored on the group.
"""
from __future__ import annotations

import contextlib
import contextvars
import datetime as dt
import json
import math
from decimal import ROUND_CEILING, Decimal

from .core import Settings, audit, notify
from .db import Db
from .errors import ApiError
from .pricing import BOYCOTT_BLOCKED
from .security import AuthUser

TWO = Decimal("0.01")

MEMBERS_SQL = """
SELECT p.id, p.name, p.original_price, p.current_price, p.cost_price, p.min_price, p.boycott_status, p.active,
       p.price_source, COALESCE(i.quantity, 0) AS stock,
       (SELECT COALESCE(sum(b.quantity_remaining), 0) FROM inventory_batches b WHERE b.product_id = p.id
          AND b.quantity_remaining > 0 AND (b.expiration_date IS NULL OR b.expiration_date >= CURRENT_DATE))::int AS sellable,
       (SELECT min(b.expiration_date) FROM inventory_batches b WHERE b.product_id = p.id
          AND b.quantity_remaining > 0 AND b.expiration_date >= CURRENT_DATE) AS nearest,
       (SELECT COALESCE(sum(b.quantity_remaining), 0) FROM inventory_batches b WHERE b.product_id = p.id
          AND b.quantity_remaining > 0 AND b.expiration_date < CURRENT_DATE)::int AS expired_units,
       (SELECT COALESCE(sum(h.quantity_sold), 0) / 28.0 FROM historical_sales h WHERE h.product_id = p.id
          AND h.sale_date >= CURRENT_DATE - 28 AND h.sale_date < CURRENT_DATE)::float AS daily_sales
FROM products p LEFT JOIN inventory i ON i.product_id = p.id
WHERE p.active AND (p.discount_group_id = %(g)s OR (p.discount_group_id IS NULL AND %(cat)s IS NOT NULL AND p.category_id IN
      (SELECT id FROM categories WHERE id = %(cat)s OR parent_id = %(cat)s)))
ORDER BY p.id
"""


def rules(db: Db) -> list[dict]:
    return db.all("""SELECT id, min_days AS "minDays", max_days AS "maxDays", discount_pct::float AS "discountPct"
                     FROM discount_rules ORDER BY min_days""")


def tier_pct(days_left: int, tiers: list[dict]) -> float:
    for t in tiers:
        if days_left >= t["minDays"] and (t["maxDays"] is None or days_left <= t["maxDays"]):
            return t["discountPct"]
    return 0.0


def floor_price(p: dict, s: Settings) -> Decimal:
    margin = Decimal(str(s.float("pricing.cost_floor_margin_pct")))
    step = Decimal(s.get("pricing.floor_step") or "0.01")
    cost_floor = (p["cost_price"] * (1 + margin / 100)).quantize(TWO, ROUND_CEILING) + step
    return max(cost_floor, p["min_price"] or Decimal("0"))


def price_at(original: Decimal, pct: float) -> Decimal:
    return (original * Decimal(str(1 - pct / 100))).quantize(TWO, ROUND_CEILING)


def _excluded(p: dict, block_review: bool) -> str | None:
    if p["boycott_status"] in BOYCOTT_BLOCKED:
        return "BOYCOTT"
    if p["boycott_status"] == "UNDER_REVIEW" and block_review:
        return "BOYCOTT_UNDER_REVIEW"
    if p["sellable"] <= 0:
        return "EXPIRED" if p["expired_units"] > 0 else "NO_STOCK"
    return None


def decide(group: dict, members: list[dict], s: Settings, tiers: list[dict], ref: dt.date) -> dict:
    """Pure decision for one group (no writes) - also used to explain the result in the UI."""
    block_review = s.bool("boycott.block_under_review")
    window = s.int("discount.window_days")
    eligible, excluded = [], []
    for p in members:
        why = _excluded(p, block_review)
        (excluded if why else eligible).append({**p, "why": why})
    steps = [{"step": "members", "eligible": len(eligible), "excluded": len(excluded),
              "excludedBy": {k: sum(1 for x in excluded if x["why"] == k) for k in {x["why"] for x in excluded}}}]
    in_window = [p for p in eligible if p["nearest"] is not None and (p["nearest"] - ref).days <= window]
    if not group["active"] or not in_window:
        steps.append({"step": "nearest", "date": None, "reason": "GROUP_INACTIVE" if not group["active"] else "NOTHING_IN_WINDOW"})
        return {"pct": 0.0, "nearest": None, "daysLeft": None, "eligible": eligible, "excluded": excluded, "steps": steps}
    lead = min(in_window, key=lambda p: (p["nearest"], p["id"]))
    days_left = (lead["nearest"] - ref).days
    pct = tier_pct(days_left, tiers)
    steps.append({"step": "nearest", "date": lead["nearest"].isoformat(), "daysLeft": days_left, "product": lead["name"]})
    steps.append({"step": "tier", "pct": pct})
    if group["stock_adjustment"] and pct > 0:
        stock = sum(p["sellable"] for p in eligible)
        expected = sum(p["daily_sales"] for p in eligible) * (days_left + 1)
        ratio = s.float("discount.overstock_ratio")
        over = expected > 0 and stock > ratio * expected
        add = s.float("discount.stock_adjust_pct") if over else 0.0
        steps.append({"step": "stock", "groupStock": stock, "expectedSales": round(expected, 1), "ratio": ratio,
                      "overstocked": over, "addedPct": add})
        pct += add
    cap = s.float("discount.max_pct")
    if pct > cap:
        steps.append({"step": "cap", "maxPct": cap})
        pct = cap
    limiting = None
    for p in eligible:
        allowed = math.floor((1 - float(floor_price(p, s)) / float(p["original_price"])) * 100 * 100) / 100
        while allowed > 0 and price_at(p["original_price"], allowed) < floor_price(p, s):
            allowed = round(allowed - 0.01, 2)
        allowed = max(0.0, allowed)
        if allowed < pct:
            pct, limiting = allowed, p
    if limiting is not None:
        pct = math.floor(pct)  # whole percentages read better and stay below every floor
        steps.append({"step": "floor", "pct": pct, "product": limiting["name"], "cost": float(limiting["cost_price"])})
    return {"pct": round(pct, 2), "nearest": lead["nearest"], "daysLeft": days_left, "eligible": eligible,
            "excluded": excluded, "steps": steps}


def _set_price(db: Db, run_id: int, group_id: int, p: dict, new_price: Decimal, new_pct: float, reason: str,
               source: str) -> bool:
    if p["current_price"] == new_price and (p["price_source"] == source or new_price == p["original_price"]):
        return False
    old_pct = float(round((1 - p["current_price"] / p["original_price"]) * 100, 2)) if p["original_price"] else 0.0
    db.exec("UPDATE products SET current_price = %(n)s, price_source = %(s)s, updated_at = now() WHERE id = %(id)s",
            {"n": new_price, "s": source, "id": p["id"]})
    db.exec("""INSERT INTO discount_history (run_id, group_id, product_id, old_pct, new_pct, old_price, new_price, reason)
               VALUES (%(r)s, %(g)s, %(p)s, %(o)s, %(n)s, %(op)s, %(np)s, %(why)s)""",
            {"r": run_id, "g": group_id, "p": p["id"], "o": max(old_pct, 0), "n": new_pct, "op": p["current_price"],
             "np": new_price, "why": reason})
    db.exec("""INSERT INTO price_history (product_id, old_price, new_price, discount_pct, reason)
               VALUES (%(p)s, %(o)s, %(n)s, %(d)s, %(r)s)""",
            {"p": p["id"], "o": p["current_price"], "n": new_price, "d": new_pct,
             "r": "BOYCOTT" if reason == "BOYCOTT" else "GROUP_DISCOUNT"})
    return True


def run(db: Db, trigger: str = "MANUAL", actor: AuthUser | None = None, group_ids: list[int] | None = None) -> dict:
    s = Settings(db)
    if not s.bool("discount.engine_enabled") and trigger != "MANUAL":
        return {"enabled": False, "groups": 0, "changed": 0}
    ref = dt.date.today()
    tiers = rules(db)
    groups = db.all("SELECT * FROM discount_groups" + (" WHERE id = ANY(%(ids)s)" if group_ids else "") + " ORDER BY id",
                    {"ids": group_ids} if group_ids else None)
    run_id = db.val("INSERT INTO discount_runs (trigger, user_id) VALUES (%(t)s, %(u)s) RETURNING id",
                    {"t": trigger, "u": actor.id if actor else None})
    changed, results = 0, []
    for g in groups:
        members = db.all(MEMBERS_SQL, {"g": g["id"], "cat": g["category_id"]})
        d = decide(g, members, s, tiers, ref)
        for p in d["eligible"]:
            new = price_at(p["original_price"], d["pct"]) if d["pct"] > 0 else p["original_price"]
            src = "GROUP" if d["pct"] > 0 else ("MANUAL" if p["price_source"] == "GROUP" else p["price_source"])
            if d["pct"] > 0 or p["price_source"] == "GROUP":
                changed += _set_price(db, run_id, g["id"], p, new, d["pct"], f"GROUP {d['pct']:.0f}% (nearest {d['nearest']})"
                                      if d["pct"] else "GROUP_ENDED", src)
        for p in d["excluded"]:
            # boycott / expired / no stock: never discounted - restore the original price
            if p["current_price"] < p["original_price"] and (p["why"] in ("BOYCOTT", "EXPIRED") or p["price_source"] == "GROUP"):
                changed += _set_price(db, run_id, g["id"], p, p["original_price"], 0.0, p["why"], "MANUAL")
        old_pct = float(g["current_pct"])
        db.exec("""UPDATE discount_groups SET current_pct = %(p)s, nearest_expiration = %(n)s, decision_json = %(j)s,
                   decided_at = now() WHERE id = %(id)s""",
                {"p": d["pct"], "n": d["nearest"], "j": json.dumps(d["steps"], default=str), "id": g["id"]})
        if abs(old_pct - d["pct"]) > 1e-6:
            notify(db, "DISCOUNT_CHANGED", "INFO", None, None, f"Discount {g['name']}: {old_pct:.0f}% → {d['pct']:.0f}%",
                   f"Endirim {g['name_az']}: {old_pct:.0f}% → {d['pct']:.0f}%",
                   f"{len(d['eligible'])} products, nearest expiry {d['nearest'] or '—'}.",
                   f"{len(d['eligible'])} məhsul, ən yaxın son istifadə tarixi {d['nearest'] or '—'}.",
                   f"DISC:{g['id']}:{run_id}")
        results.append({"groupId": g["id"], "pct": d["pct"], "eligible": len(d["eligible"]), "excluded": len(d["excluded"])})
    db.exec("UPDATE discount_runs SET groups = %(g)s, changed = %(c)s, summary = %(s)s WHERE id = %(id)s",
            {"g": len(groups), "c": changed, "s": json.dumps(results), "id": run_id})
    if actor:
        audit(db, actor, "DISCOUNT_ENGINE_RUN", "DISCOUNT_RUN", run_id, {"groups": len(groups), "changed": changed})
    return {"enabled": True, "runId": run_id, "groups": len(groups), "changed": changed, "results": results}


def group_of(db: Db, product_id: int) -> int | None:
    return db.val("""SELECT COALESCE(p.discount_group_id,
                       (SELECT g.id FROM discount_groups g JOIN categories c ON c.id = p.category_id
                        WHERE g.category_id IN (c.id, c.parent_id) ORDER BY (g.category_id = c.id) DESC LIMIT 1))
                     FROM products p WHERE p.id = %(p)s""", {"p": product_id})


_deferred: contextvars.ContextVar[set | None] = contextvars.ContextVar("discount_deferred", default=None)


@contextlib.contextmanager
def deferred(db: Db, actor: AuthUser | None = None, trigger: str = "IMPORT"):
    """Bulk operations (imports): collect the touched groups and recalculate each one once at the end."""
    token = _deferred.set(set())
    try:
        yield
        groups = _deferred.get()
    finally:
        _deferred.reset(token)
    if groups:
        run(db, trigger, actor, sorted(groups))


def recalculate_for_product(db: Db, product_id: int, trigger: str = "PRODUCT_CHANGE") -> None:
    g = group_of(db, product_id)
    pending = _deferred.get()
    if g is not None and pending is not None:
        pending.add(g)
        return
    if g is not None:
        run(db, trigger, None, [g])
    else:  # not in any group: still never discount a boycott product
        p = db.one("SELECT boycott_status, current_price, original_price FROM products WHERE id = %(id)s", {"id": product_id})
        if p and p["boycott_status"] in BOYCOTT_BLOCKED and p["current_price"] < p["original_price"]:
            db.exec("UPDATE products SET current_price = original_price, price_source = 'MANUAL' WHERE id = %(id)s",
                    {"id": product_id})


# ------------------------------------------------------------------ read models for the Smart Discounts page
def overview(db: Db) -> dict:
    s, ref, tiers = Settings(db), dt.date.today(), rules(db)
    out = []
    for g in db.all("""SELECT g.*, c.name AS category_name, c.name_az AS category_name_az FROM discount_groups g
                       LEFT JOIN categories c ON c.id = g.category_id ORDER BY g.name"""):
        members = db.all(MEMBERS_SQL, {"g": g["id"], "cat": g["category_id"]})
        d = decide(g, members, s, tiers, ref)
        orig = sum(p["original_price"] * p["sellable"] for p in d["eligible"])
        disc = sum(price_at(p["original_price"], d["pct"]) * p["sellable"] if d["pct"] else p["original_price"] * p["sellable"]
                   for p in d["eligible"])
        out.append({
            "id": g["id"], "name": g["name"], "nameAz": g["name_az"], "categoryId": g["category_id"],
            "categoryName": g["category_name"], "categoryNameAz": g["category_name_az"], "active": g["active"],
            "stockAdjustment": g["stock_adjustment"], "description": g["description"],
            "appliedPct": float(g["current_pct"]), "calculatedPct": d["pct"], "nearestExpiration": d["nearest"],
            "daysLeft": d["daysLeft"], "decidedAt": g["decided_at"], "steps": d["steps"],
            "products": [{"id": p["id"], "name": p["name"], "boycottStatus": p["boycott_status"], "stock": p["stock"],
                          "sellable": p["sellable"], "nearest": p["nearest"], "originalPrice": p["original_price"],
                          "currentPrice": p["current_price"], "floorPrice": floor_price(p, s),
                          "excludedBy": p["why"]} for p in d["eligible"] + d["excluded"]],
            "eligibleCount": len(d["eligible"]),
            "boycottExcluded": sum(1 for p in d["excluded"] if p["why"] in ("BOYCOTT", "BOYCOTT_UNDER_REVIEW")),
            "expiredExcluded": sum(1 for p in d["excluded"] if p["why"] == "EXPIRED"),
            "originalValue": orig, "discountedValue": disc})
    return {"groups": out, "rules": tiers, "settings": {k: s.get(k) for k in (
        "discount.engine_enabled", "discount.window_days", "discount.stock_adjust_pct", "discount.overstock_ratio",
        "discount.max_pct", "pricing.floor_step")},
        "lastRun": db.one("""SELECT id, started_at AS "startedAt", trigger, groups, changed FROM discount_runs
                             ORDER BY id DESC LIMIT 1""")}


def history(db: Db, group_id: int | None = None, limit: int = 200) -> list[dict]:
    return db.all("""SELECT h.id, h.group_id AS "groupId", g.name AS "groupName", g.name_az AS "groupNameAz",
                            h.product_id AS "productId", p.name AS "productName", p.boycott_status AS "boycottStatus",
                            h.old_pct::float AS "oldPct", h.new_pct::float AS "newPct", h.old_price AS "oldPrice",
                            h.new_price AS "newPrice", h.reason, h.created_at AS "createdAt"
                     FROM discount_history h LEFT JOIN discount_groups g ON g.id = h.group_id
                     LEFT JOIN products p ON p.id = h.product_id
                     WHERE (%(g)s::bigint IS NULL OR h.group_id = %(g)s)
                     ORDER BY h.id DESC LIMIT %(l)s""", {"g": group_id, "l": max(1, min(limit, 1000))})


# ------------------------------------------------------------------ admin edits
def save_rules(db: Db, tiers: list[dict], actor: AuthUser) -> list[dict]:
    clean = sorted(({"min": int(t["minDays"]), "max": None if t.get("maxDays") in (None, "") else int(t["maxDays"]),
                     "pct": float(t["discountPct"])} for t in tiers), key=lambda t: t["min"])
    if not clean:
        raise ApiError.bad("RULES_REQUIRED", "At least one rule is required")
    for a, b in zip(clean, clean[1:]):
        if a["max"] is None or a["max"] >= b["min"]:
            raise ApiError.bad("RULES_OVERLAP", "Day ranges must not overlap")
    for t in clean:
        if not 0 <= t["pct"] < 100 or t["min"] < 0 or (t["max"] is not None and t["max"] < t["min"]):
            raise ApiError.bad("RULES_INVALID", "Invalid rule")
    db.exec("DELETE FROM discount_rules")
    for t in clean:
        db.exec("INSERT INTO discount_rules (min_days, max_days, discount_pct) VALUES (%(a)s, %(b)s, %(p)s)",
                {"a": t["min"], "b": t["max"], "p": t["pct"]})
    audit(db, actor, "DISCOUNT_RULES_UPDATED", "DISCOUNT_RULES", None, {"rules": clean})
    run(db, "SETTINGS", actor)
    return rules(db)


def save_group(db: Db, group_id: int | None, body: dict, actor: AuthUser) -> dict:
    name, name_az = (body.get("name") or "").strip(), (body.get("nameAz") or "").strip()
    if not name or not name_az:
        raise ApiError.bad("VALIDATION_ERROR", "Name (EN and AZ) is required")
    cat = body.get("categoryId") or None
    if cat and db.val("SELECT 1 FROM discount_groups WHERE category_id = %(c)s AND id <> COALESCE(%(id)s, -1)",
                      {"c": cat, "id": group_id}):
        raise ApiError.conflict("CATEGORY_HAS_GROUP", "This category already has a discount group")
    params = {"n": name, "a": name_az, "c": cat, "act": bool(body.get("active", True)),
              "st": bool(body.get("stockAdjustment", True)), "d": body.get("description"), "id": group_id}
    if group_id is None:
        group_id = db.val("""INSERT INTO discount_groups (name, name_az, category_id, active, stock_adjustment, description)
                             VALUES (%(n)s, %(a)s, %(c)s, %(act)s, %(st)s, %(d)s) RETURNING id""", params)
    else:
        if not db.exec("""UPDATE discount_groups SET name = %(n)s, name_az = %(a)s, category_id = %(c)s, active = %(act)s,
                          stock_adjustment = %(st)s, description = %(d)s, updated_at = now() WHERE id = %(id)s""", params):
            raise ApiError.not_found("Discount group")
    for pid in body.get("productIds") or []:
        db.exec("UPDATE products SET discount_group_id = %(g)s WHERE id = %(p)s", {"g": group_id, "p": int(pid)})
    audit(db, actor, "DISCOUNT_GROUP_SAVED", "DISCOUNT_GROUP", group_id, {"name": name})
    run(db, "SETTINGS", actor, [group_id])
    return next(g for g in overview(db)["groups"] if g["id"] == group_id)


def delete_group(db: Db, group_id: int, actor: AuthUser) -> None:
    affected = [r["id"] for r in db.all("SELECT id FROM products WHERE discount_group_id = %(g)s", {"g": group_id})]
    g = db.one("SELECT category_id FROM discount_groups WHERE id = %(g)s", {"g": group_id})
    if g is None:
        raise ApiError.not_found("Discount group")
    db.exec("UPDATE discount_groups SET active = FALSE WHERE id = %(g)s", {"g": group_id})
    run(db, "SETTINGS", actor, [group_id])  # restores original prices of its products
    db.exec("UPDATE products SET discount_group_id = NULL WHERE discount_group_id = %(g)s", {"g": group_id})
    db.exec("DELETE FROM discount_groups WHERE id = %(g)s", {"g": group_id})
    audit(db, actor, "DISCOUNT_GROUP_DELETED", "DISCOUNT_GROUP", group_id, {"products": affected})
