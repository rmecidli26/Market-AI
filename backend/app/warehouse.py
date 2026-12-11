"""Warehouse overview: every product (uploaded or earlier) with its codes, stock and sales - sold / unsold split."""
from __future__ import annotations

import datetime as dt

from .db import Db
from .errors import ApiError
from .normalize import normalize
from .products import Thresholds, expiration_status

OVERVIEW_SQL = """
SELECT p.id, p.barcode, p.name, b.name AS brand, c.name AS category, c.name_az AS category_az, p.boycott_status,
       COALESCE(i.quantity, 0) AS stock, i.reorder_level, p.cost_price, p.current_price, p.original_price, p.expiration_date,
       p.created_at, p.is_synthetic,
       COALESCE(s.units, 0) AS units_sold, COALESCE(s.revenue, 0) AS revenue, s.last_sold,
       COALESCE(t.received, 0) AS received, t.last_received
FROM products p
JOIN categories c ON c.id = p.category_id
LEFT JOIN brands b ON b.id = p.brand_id
LEFT JOIN inventory i ON i.product_id = p.id
LEFT JOIN (SELECT product_id, sum(quantity_sold) AS units, sum(revenue) AS revenue, max(sale_date) AS last_sold
           FROM historical_sales WHERE sale_date BETWEEN %(f)s AND %(t)s GROUP BY product_id) s ON s.product_id = p.id
LEFT JOIN (SELECT product_id, sum(quantity_change) AS received, max(created_at) AS last_received
           FROM inventory_transactions WHERE type IN ('INCOMING', 'IMPORT') AND quantity_change > 0
           GROUP BY product_id) t ON t.product_id = p.id
WHERE p.active
"""


def code_of(product_id: int) -> str:
    """Internal product code shown next to the barcode (stable, derived from the id)."""
    return f"MAI-{product_id:05d}"


def overview(db: Db, filter_: str = "all", start: dt.date | None = None, end: dt.date | None = None,
             q: str | None = None, show_boycott: bool = True) -> dict:
    if filter_ not in ("all", "sold", "unsold"):
        raise ApiError.bad("BAD_REQUEST", "filter must be all, sold or unsold")
    end = end or dt.date.today()
    start = start or end - dt.timedelta(days=29)
    if start > end:
        raise ApiError.bad("BAD_REQUEST", "from must be before to")
    rows = db.all(OVERVIEW_SQL + " ORDER BY p.name", {"f": start, "t": end})
    t = Thresholds(db)
    today = dt.date.today()
    nq = normalize(q) if q else None
    items, counts = [], {"all": 0, "sold": 0, "unsold": 0}
    for r in rows:
        if not show_boycott and r["boycott_status"] in ("RESTRICTED", "FLAGGED"):
            continue
        code = code_of(r["id"])
        if nq and nq not in normalize(f"{r['name']} {r['brand'] or ''} {r['barcode'] or ''} {code}"):
            continue
        sold = float(r["units_sold"]) > 0
        counts["all"] += 1
        counts["sold" if sold else "unsold"] += 1
        if filter_ == "sold" and not sold or filter_ == "unsold" and sold:
            continue
        items.append({
            "id": r["id"], "code": code, "barcode": r["barcode"], "name": r["name"], "brand": r["brand"],
            "category": r["category"], "categoryAz": r["category_az"], "boycottStatus": r["boycott_status"],
            "stock": r["stock"], "reorderLevel": r["reorder_level"],
            "lowStock": r["reorder_level"] is not None and r["stock"] <= r["reorder_level"],
            "costPrice": r["cost_price"], "currentPrice": r["current_price"], "originalPrice": r["original_price"],
            "stockValue": round(float(r["cost_price"]) * r["stock"], 2),
            "expirationDate": r["expiration_date"],
            "expirationStatus": expiration_status(r["expiration_date"], today, t.critical, t.soon),
            "unitsSold": r["units_sold"], "revenue": r["revenue"], "lastSold": r["last_sold"],
            "received": r["received"], "lastReceived": r["last_received"], "addedAt": r["created_at"],
            "sold": sold, "synthetic": r["is_synthetic"]})
    return {"from": start, "to": end, "filter": filter_, "counts": counts, "items": items}
