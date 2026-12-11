"""Competitor prices: manual Excel imports and optional authorised JSON feeds. Nothing is ever estimated."""
from __future__ import annotations

import datetime as dt
import json
import logging
import urllib.request
from decimal import ROUND_HALF_UP, Decimal

from .config import settings as env
from .core import Settings, audit, notify
from .db import Db
from .normalize import clean_display_name, normalize
from .security import AuthUser

log = logging.getLogger(__name__)
FOUR = Decimal("0.0001")


# ------------------------------------------------------------------ units
def base_unit(unit: str | None) -> str | None:
    return {"L": "L", "ML": "L", "KG": "KG", "G": "KG", "PCS": "PCS"}.get((unit or "").upper())


def quantity_in_base(size, unit: str | None) -> Decimal | None:
    if base_unit(unit) is None:
        return None
    s = Decimal(str(size)) if size is not None else Decimal("1")
    if s <= 0:
        return None
    return s / 1000 if unit.upper() in ("ML", "G") else s


def unit_price(price, size, unit) -> Decimal | None:
    q = quantity_in_base(size, unit)
    return None if q is None else (Decimal(str(price)) / q).quantize(FOUR, ROUND_HALF_UP)


def comparable(a: str | None, b: str | None) -> bool:
    return base_unit(a) is not None and base_unit(a) == base_unit(b)


# ------------------------------------------------------------------ freshness
def freshness(checked: dt.datetime, s: Settings) -> str:
    age = dt.datetime.now(dt.timezone.utc) - checked
    if age <= dt.timedelta(hours=s.int("competitor.stale_hours")):
        return "FRESH"
    if age <= dt.timedelta(days=s.int("competitor.expired_days")):
        return "STALE"
    return "EXPIRED"


_SELECT = """SELECT id, retailer_name AS "retailerName", product_name AS "productName", brand, barcode,
                    product_id AS "productId", price, currency, package_size AS "packageSize", unit,
                    unit_price AS "unitPrice", source_type AS "sourceType", source_ref AS "sourceRef",
                    last_checked_at AS "lastCheckedAt", is_synthetic AS synthetic FROM competitor_prices"""


def _dto(r: dict, s: Settings) -> dict:
    return {**r, "freshness": freshness(r["lastCheckedAt"], s)}


def list_prices(db: Db, page: int, size: int) -> dict:
    from .products import page_of
    s = Settings(db)
    size, page = max(1, min(size, 200)), max(0, page)
    total = db.val("SELECT count(*) FROM competitor_prices")
    rows = db.all(_SELECT + " ORDER BY last_checked_at DESC LIMIT %(l)s OFFSET %(o)s", {"l": size, "o": page * size})
    return page_of([_dto(r, s) for r in rows], page, size, total)


def match_product(db: Db, barcode: str | None, name: str, brand: str | None, unit: str | None) -> int | None:
    if barcode:
        pid = db.val("SELECT id FROM products WHERE barcode = %(b)s AND active", {"b": barcode.strip()})
        if pid:
            return pid
    nb = normalize(brand)
    row = db.one("""SELECT p.id, p.unit FROM products p LEFT JOIN brands b ON b.id = p.brand_id
                    WHERE p.active AND p.normalized_name = %(n)s AND
                          (CASE WHEN %(nb)s = '' THEN p.brand_id IS NULL ELSE b.normalized_name = %(nb)s END)
                    ORDER BY p.id LIMIT 1""", {"n": normalize(name), "nb": nb})
    if row and (unit is None or comparable(row["unit"], unit)):
        return row["id"]
    return None


def save(db: Db, rec: dict, source_type: str, synthetic: bool = False) -> dict:
    """rec keys: retailer_name, product_name, brand, barcode, price, currency, package_size, unit, source_url, checked_at."""
    s = Settings(db)
    price = Decimal(str(rec["price"])).quantize(Decimal("0.01"), ROUND_HALF_UP)
    retailer = clean_display_name(rec["retailer_name"])
    norm = normalize(rec["product_name"])
    currency = (rec.get("currency") or "AZN").upper()
    pid = match_product(db, rec.get("barcode"), rec["product_name"], rec.get("brand"), rec.get("unit"))
    prev = db.one("""SELECT price, currency FROM competitor_prices WHERE lower(retailer_name) = lower(%(r)s)
                     AND normalized_name = %(n)s ORDER BY last_checked_at DESC LIMIT 1""", {"r": retailer, "n": norm})
    row = db.one("""INSERT INTO competitor_prices (retailer_name, product_name, normalized_name, brand, barcode, product_id, price,
                      currency, package_size, unit, unit_price, source_type, source_ref, last_checked_at, is_synthetic)
                    VALUES (%(r)s, %(pn)s, %(n)s, %(b)s, %(bc)s, %(pid)s, %(p)s, %(c)s, %(sz)s, %(u)s, %(up)s, %(st)s, %(src)s,
                      %(chk)s, %(syn)s) RETURNING id""", {
        "r": retailer, "pn": clean_display_name(rec["product_name"]), "n": norm, "b": clean_display_name(rec.get("brand")) or None,
        "bc": rec.get("barcode"), "pid": pid, "p": price, "c": currency, "sz": rec.get("package_size"), "u": rec.get("unit"),
        "up": unit_price(price, rec.get("package_size"), rec.get("unit")), "st": source_type, "src": rec["source_url"],
        "chk": rec["checked_at"], "syn": synthetic})
    if prev and prev["price"] > 0 and prev["currency"] == currency:
        change = abs(price - prev["price"]) / prev["price"] * 100
        if change >= Decimal(str(s.float("competitor.change_alert_pct"))):
            msg = f"{retailer}: {prev['price']} → {price} {currency} ({change:.1f}%)"
            notify(db, "COMPETITOR_PRICE_CHANGE", "INFO", "MANAGER", pid, f"Competitor price change: {rec['product_name']}",
                   f"Rəqib qiyməti dəyişdi: {rec['product_name']}", msg, msg,
                   f"COMP:{retailer}:{norm}:{rec['checked_at']}")
    return {"id": row["id"], "productId": pid}


def comparable_package_price(db: Db, product: dict) -> Decimal | None:
    """Lowest FRESH, non-synthetic AZN competitor price converted to this product's package. None = no verified price."""
    q = quantity_in_base(product["package_size"], product["unit"])
    if q is None:
        return None
    s = Settings(db)
    best = None
    for c in db.all("""SELECT unit, unit_price, last_checked_at FROM competitor_prices
                       WHERE product_id = %(p)s AND currency = 'AZN' AND unit_price IS NOT NULL AND NOT is_synthetic""",
                    {"p": product["id"]}):
        if comparable(c["unit"], product["unit"]) and freshness(c["last_checked_at"], s) == "FRESH":
            best = c["unit_price"] if best is None else min(best, c["unit_price"])
    return None if best is None else (best * q).quantize(Decimal("0.01"), ROUND_HALF_UP)


def compare(db: Db, product: dict) -> dict:
    s = Settings(db)
    rows = [_dto(r, s) for r in db.all(_SELECT + " WHERE product_id = %(p)s ORDER BY last_checked_at DESC", {"p": product["id"]})]
    ours = unit_price(product["current_price"], product["package_size"], product["unit"])
    fresh = [r["unitPrice"] for r in rows if r["freshness"] == "FRESH" and r["unitPrice"] is not None
             and r["currency"] == "AZN" and comparable(r["unit"], product["unit"])]
    lowest = min(fresh) if fresh else None
    diff = None if lowest is None or ours is None or lowest == 0 else ((ours - lowest) / lowest * 100).quantize(Decimal("0.1"))
    return {"productId": product["id"], "productName": product["name"], "ourPrice": product["current_price"],
            "ourUnitPrice": ours, "baseUnit": base_unit(product["unit"]), "competitors": rows,
            "lowestFreshUnitPrice": lowest, "differencePct": diff, "verifiedPriceAvailable": lowest is not None,
            "message": None if lowest is not None else "No verified competitor price available"}


# ------------------------------------------------------------------ live providers
def _feeds() -> list[tuple[str, str, str]]:
    out = []
    for part in (env.competitor_feeds or "").split(","):
        bits = [b.strip() for b in part.split("|")]
        if len(bits) >= 2 and bits[1].startswith("https://"):
            out.append((bits[0], bits[1], bits[2] if len(bits) > 2 else ""))
    return out


def provider_status() -> list[dict]:
    return [{"id": "http-json-feed", "configured": bool(_feeds())}]


def sync(db: Db, actor: AuthUser) -> dict:
    saved = 0
    for retailer, url, token in _feeds():
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "MarketAI-PriceFeed/1.0"})
            if token:
                req.add_header("Authorization", f"Bearer {token}")
            with urllib.request.urlopen(req, timeout=30) as r:  # noqa: S310 - admin-configured HTTPS feed
                items = json.loads(r.read().decode("utf-8"))
            for n in items:
                if not isinstance(n.get("price"), (int, float)) or not str(n.get("product_name", "")).strip():
                    continue
                checked = dt.datetime.fromisoformat(n["checked_at"].replace("Z", "+00:00")) if n.get("checked_at") \
                    else dt.datetime.now(dt.timezone.utc)
                save(db, {"retailer_name": retailer, "product_name": n["product_name"], "brand": n.get("brand"),
                          "barcode": n.get("barcode"), "price": n["price"], "currency": n.get("currency", "AZN"),
                          "package_size": n.get("package_size"), "unit": n.get("unit"), "source_url": n.get("url") or url,
                          "checked_at": checked}, "FEED")
                saved += 1
        except Exception as exc:
            log.warning("Competitor feed %s failed: %s", retailer, exc)
    used = [f[0] for f in _feeds()]
    audit(db, actor, "COMPETITOR_SYNC", "COMPETITOR_PRICE", None, {"providers": used, "saved": saved})
    return {"providers": used, "saved": saved,
            "message": "OK" if used else "No live competitor data provider is configured. Use Excel import."}


def delete(db: Db, price_id: int, actor: AuthUser) -> None:
    db.exec("DELETE FROM competitor_prices WHERE id = %(id)s", {"id": price_id})
    audit(db, actor, "COMPETITOR_PRICE_DELETED", "COMPETITOR_PRICE", price_id, {})
