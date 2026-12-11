"""Reports (tables + summaries, every figure from the database), the Market AI dashboard and expiration overview."""
from __future__ import annotations

import datetime as dt

from . import excel
from .core import Settings
from .db import Db
from .errors import ApiError

KINDS = ["inventory", "products", "categories", "expiration", "discounts", "boycott", "imports", "stock_movements", "sales"]


def _filters(f: dict) -> tuple[str, dict]:
    """Common filters on product p / category c."""
    w, p = [], {}
    if f.get("productId"):
        w.append("p.id = %(pid)s")
        p["pid"] = int(f["productId"])
    if f.get("categoryId"):
        w.append("(c.id = %(cid)s OR c.parent_id = %(cid)s)")
        p["cid"] = int(f["categoryId"])
    if f.get("boycott") == "BOYCOTT":
        w.append("p.boycott_status IN ('RESTRICTED', 'FLAGGED')")
    elif f.get("boycott") == "NOT_BOYCOTT":
        w.append("p.boycott_status NOT IN ('RESTRICTED', 'FLAGGED')")
    elif f.get("boycott"):
        w.append("p.boycott_status = %(bs)s")
        p["bs"] = f["boycott"]
    if f.get("groupId"):
        w.append("""(p.discount_group_id = %(gid)s OR (p.discount_group_id IS NULL AND
                     (SELECT category_id FROM discount_groups WHERE id = %(gid)s) IN (c.id, c.parent_id)))""")
        p["gid"] = int(f["groupId"])
    return (" AND " + " AND ".join(w)) if w else "", p


def _period(f: dict, days: int = 30) -> tuple[dt.date, dt.date]:
    end = f.get("to") or dt.date.today()
    start = f.get("from") or end - dt.timedelta(days=days - 1)
    if start > end:
        raise ApiError.bad("BAD_REQUEST", "from must be before to")
    return start, end


PRODUCT_BASE = """FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN brands b ON b.id = p.brand_id
                  LEFT JOIN inventory i ON i.product_id = p.id WHERE p.active"""


def run(db: Db, kind: str, f: dict) -> dict:
    if kind not in KINDS:
        raise ApiError.not_found("Report")
    where, p = _filters(f)
    start, end = _period(f)
    p.update({"f": start, "t": end})
    if kind == "inventory":
        rows = db.all(f"""SELECT p.id, p.barcode, p.name, c.name AS category, c.name_az AS category_az, p.boycott_status,
                                 COALESCE(i.quantity, 0) AS stock, i.reorder_level,
                                 (SELECT count(*) FROM inventory_batches x WHERE x.product_id = p.id AND x.quantity_remaining > 0)::int AS batches,
                                 round(COALESCE(i.quantity, 0) * p.cost_price, 2) AS cost_value,
                                 round(COALESCE(i.quantity, 0) * p.current_price, 2) AS retail_value,
                                 (COALESCE(i.quantity, 0) <= COALESCE(i.reorder_level, 0)) AS low_stock
                          {PRODUCT_BASE}{where} ORDER BY cost_value DESC""", p)
        summary = {"products": len(rows), "units": sum(r["stock"] for r in rows), "costValue": sum(r["cost_value"] for r in rows),
                   "retailValue": sum(r["retail_value"] for r in rows), "lowStock": sum(1 for r in rows if r["low_stock"])}
    elif kind == "products":
        rows = db.all(f"""SELECT p.id, p.barcode, p.name, b.name AS brand, c.name AS category, c.name_az AS category_az,
                                 p.cost_price, p.original_price, p.current_price,
                                 round((1 - p.current_price / p.original_price) * 100, 1) AS discount_pct, p.price_source,
                                 COALESCE(i.quantity, 0) AS stock, p.expiration_date, p.boycott_status, p.created_at::date AS created
                          {PRODUCT_BASE}{where} ORDER BY p.name""", p)
        summary = {"products": len(rows), "onSale": sum(1 for r in rows if r["discount_pct"] > 0),
                   "boycott": sum(1 for r in rows if r["boycott_status"] in ("RESTRICTED", "FLAGGED"))}
    elif kind == "categories":
        rows = db.all(f"""SELECT c.id, c.name, c.name_az AS category_az, pc.name AS parent, count(p.id)::int AS products,
                                 COALESCE(sum(i.quantity), 0)::int AS units, round(COALESCE(sum(i.quantity * p.cost_price), 0), 2) AS cost_value,
                                 (SELECT COALESCE(sum(h.revenue), 0) FROM historical_sales h JOIN products q ON q.id = h.product_id
                                  WHERE q.category_id = c.id AND h.sale_date BETWEEN %(f)s AND %(t)s) AS revenue
                          FROM categories c LEFT JOIN categories pc ON pc.id = c.parent_id
                          LEFT JOIN products p ON p.category_id = c.id AND p.active LEFT JOIN inventory i ON i.product_id = p.id
                          WHERE (%(cid)s::bigint IS NULL OR c.id = %(cid)s OR c.parent_id = %(cid)s)
                          GROUP BY c.id, pc.name ORDER BY c.name""", {**p, "cid": p.get("cid")})
        summary = {"categories": len(rows), "products": sum(r["products"] for r in rows)}
    elif kind == "expiration":
        rows = db.all(f"""SELECT x.id AS batch_id, x.batch_code, p.id, p.name, c.name AS category, c.name_az AS category_az,
                                 p.boycott_status, x.quantity_remaining AS units, x.expiration_date,
                                 (x.expiration_date - CURRENT_DATE) AS days_left,
                                 round(x.quantity_remaining * COALESCE(x.unit_cost, p.cost_price), 2) AS cost_at_risk
                          FROM inventory_batches x JOIN products p ON p.id = x.product_id JOIN categories c ON c.id = p.category_id
                          WHERE p.active AND x.quantity_remaining > 0 AND x.expiration_date IS NOT NULL
                            AND x.expiration_date <= CURRENT_DATE + %(win)s {where}
                          ORDER BY x.expiration_date, p.name""", {**p, "win": int(f.get("days") or 30)})
        summary = {"batches": len(rows), "expired": sum(1 for r in rows if r["days_left"] < 0),
                   "within1": sum(1 for r in rows if 0 <= r["days_left"] <= 1),
                   "within3": sum(1 for r in rows if 0 <= r["days_left"] <= 3),
                   "within7": sum(1 for r in rows if 0 <= r["days_left"] <= 7),
                   "costAtRisk": sum(r["cost_at_risk"] for r in rows)}
    elif kind == "discounts":
        rows = db.all(f"""SELECT h.created_at, g.name AS group_name, g.name_az AS group_az, p.id, p.name, c.name AS category,
                                 c.name_az AS category_az, p.boycott_status, h.old_pct, h.new_pct, h.old_price, h.new_price, h.reason
                          FROM discount_history h LEFT JOIN discount_groups g ON g.id = h.group_id
                          JOIN products p ON p.id = h.product_id JOIN categories c ON c.id = p.category_id
                          WHERE h.created_at::date BETWEEN %(f)s AND %(t)s
                            AND (%(gid)s::bigint IS NULL OR h.group_id = %(gid)s) {where.replace('p.discount_group_id', 'p.discount_group_id')}
                          ORDER BY h.created_at DESC LIMIT 5000""", {**p, "gid": p.get("gid")})
        summary = {"changes": len(rows), "products": len({r["id"] for r in rows})}
    elif kind == "boycott":
        rows = db.all(f"""SELECT p.id, p.barcode, p.name, b.name AS brand, c.name AS category, c.name_az AS category_az,
                                 p.boycott_status, p.boycott_override, bb.brand_name AS boycott_brand, p.boycott_match_reason AS reason,
                                 COALESCE(i.quantity, 0) AS stock,
                                 (SELECT max(created_at) FROM boycott_status_history hh WHERE hh.product_id = p.id) AS status_changed
                          {PRODUCT_BASE.replace('WHERE p.active', 'LEFT JOIN boycott_brands bb ON bb.id = p.boycott_brand_id WHERE p.active')}
                            AND p.boycott_status <> 'CLEAR' {where} ORDER BY p.boycott_status DESC, p.name""", p)
        summary = {"products": len(rows), "restricted": sum(1 for r in rows if r["boycott_status"] == "RESTRICTED"),
                   "flagged": sum(1 for r in rows if r["boycott_status"] == "FLAGGED"),
                   "underReview": sum(1 for r in rows if r["boycott_status"] == "UNDER_REVIEW")}
    elif kind == "imports":
        rows = db.all("""SELECT j.created_at, 'IMPORT' AS direction, j.import_type AS type, j.file_name, j.total_rows AS rows,
                                j.imported_rows AS ok, j.error_rows AS errors, u.email
                         FROM import_jobs j LEFT JOIN users u ON u.id = j.user_id WHERE j.created_at::date BETWEEN %(f)s AND %(t)s
                         UNION ALL
                         SELECT e.created_at, 'EXPORT', e.export_type, e.format, e.row_count, e.row_count, 0, u.email
                         FROM export_history e LEFT JOIN users u ON u.id = e.user_id WHERE e.created_at::date BETWEEN %(f)s AND %(t)s
                         ORDER BY 1 DESC LIMIT 2000""", p)
        summary = {"imports": sum(1 for r in rows if r["direction"] == "IMPORT"),
                   "exports": sum(1 for r in rows if r["direction"] == "EXPORT")}
    elif kind == "stock_movements":
        rows = db.all(f"""SELECT t.created_at, p.id, p.name, c.name AS category, c.name_az AS category_az, t.type,
                                 t.quantity_change, t.quantity_after, x.batch_code, t.reference, u.email
                          FROM inventory_transactions t JOIN products p ON p.id = t.product_id JOIN categories c ON c.id = p.category_id
                          LEFT JOIN inventory_batches x ON x.id = t.batch_id LEFT JOIN users u ON u.id = t.user_id
                          WHERE t.created_at::date BETWEEN %(f)s AND %(t)s {where.replace('p.active', 'TRUE')}
                          ORDER BY t.created_at DESC LIMIT 5000""", p)
        summary = {"movements": len(rows), "in": sum(r["quantity_change"] for r in rows if r["quantity_change"] > 0),
                   "out": -sum(r["quantity_change"] for r in rows if r["quantity_change"] < 0)}
    else:  # sales
        rows = db.all(f"""SELECT h.sale_date, p.id, p.name, c.name AS category, c.name_az AS category_az, p.boycott_status,
                                 h.quantity_sold AS units, h.revenue, h.discount_pct,
                                 round(h.revenue - h.quantity_sold * COALESCE(h.unit_cost, p.cost_price), 2) AS profit, h.is_synthetic
                          FROM historical_sales h JOIN products p ON p.id = h.product_id JOIN categories c ON c.id = p.category_id
                          WHERE h.sale_date BETWEEN %(f)s AND %(t)s {where.replace('p.active', 'TRUE')}
                          ORDER BY h.sale_date DESC, p.name LIMIT 10000""", p)
        summary = {"units": sum(r["units"] for r in rows), "revenue": sum(r["revenue"] for r in rows),
                   "profit": sum(r["profit"] for r in rows), "synthetic": bool(rows) and all(r["is_synthetic"] for r in rows)}
    return {"kind": kind, "from": start, "to": end, "summary": summary, "rows": rows,
            "columns": list(rows[0].keys()) if rows else []}


def export_xlsx(db: Db, kind: str, f: dict, lang: str) -> tuple[bytes, int]:
    rep = run(db, kind, f)
    rows = [{k: (float(v) if hasattr(v, "quantize") else v.isoformat() if hasattr(v, "isoformat") else v) for k, v in r.items()}
            for r in rep["rows"]]
    for r in rows:
        r["is_boycott"] = r.get("boycott_status") in ("RESTRICTED", "FLAGGED")
        r["is_review"] = r.get("boycott_status") == "UNDER_REVIEW"
    cols = [{"key": c, "header": c.replace("_", " ").title()} for c in rep["columns"]]
    red = {"column": "name", "flag": "is_boycott"} if any("name" == c for c in rep["columns"]) and \
        any("boycott_status" == c for c in rep["columns"]) else None
    note = (f"Market AI - {kind} - {rep['from']} .. {rep['to']}" if lang != "az" else f"Market AI - {kind} hesabatı - {rep['from']} .. {rep['to']}")
    return excel.export_table(kind, cols, rows, red, note), len(rows)


# ------------------------------------------------------------------ Market AI dashboard
def dashboard(db: Db) -> dict:
    s = Settings(db)
    soon = s.int("expiry.soon_days")
    k = db.one("""SELECT
          (SELECT count(*) FROM products WHERE active)::int AS "totalProducts",
          (SELECT count(*) FROM products WHERE active AND current_price < original_price)::int AS "onSale",
          (SELECT count(DISTINCT x.product_id) FROM inventory_batches x JOIN products p ON p.id = x.product_id
             WHERE p.active AND x.quantity_remaining > 0 AND x.expiration_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 2)::int AS "urgent",
          (SELECT count(*) FROM products WHERE active AND boycott_status IN ('RESTRICTED', 'FLAGGED'))::int AS "boycott",
          (SELECT count(DISTINCT x.product_id) FROM inventory_batches x JOIN products p ON p.id = x.product_id
             WHERE p.active AND x.quantity_remaining > 0 AND x.expiration_date < CURRENT_DATE)::int AS "expired",
          (SELECT count(*) FROM categories)::int AS "categories",
          (SELECT COALESCE(sum(i.quantity * p.cost_price), 0) FROM products p JOIN inventory i ON i.product_id = p.id
             WHERE p.active) AS "stockValue",
          (SELECT COALESCE(sum(i.quantity * p.current_price), 0) FROM products p JOIN inventory i ON i.product_id = p.id
             WHERE p.active) AS "retailValue",
          (SELECT count(*) FROM products p JOIN inventory i ON i.product_id = p.id
             WHERE p.active AND i.quantity <= i.reorder_level)::int AS "lowStock" """)
    groups = db.all("""SELECT g.id, g.name, g.name_az AS "nameAz", g.current_pct::float AS pct, g.nearest_expiration AS "nearestExpiration",
                              g.decided_at AS "decidedAt", g.active,
                              (SELECT count(*) FROM products p WHERE p.active AND p.price_source = 'GROUP' AND p.current_price < p.original_price
                                 AND (p.discount_group_id = g.id OR (p.discount_group_id IS NULL AND p.category_id IN
                                   (SELECT id FROM categories WHERE id = g.category_id OR parent_id = g.category_id))))::int AS products,
                              (SELECT COALESCE(sum(i.quantity * p.original_price), 0) FROM products p JOIN inventory i ON i.product_id = p.id
                                 WHERE p.active AND p.price_source = 'GROUP' AND (p.discount_group_id = g.id OR (p.discount_group_id IS NULL
                                   AND p.category_id IN (SELECT id FROM categories WHERE id = g.category_id OR parent_id = g.category_id))))
                                 AS "originalValue",
                              (SELECT COALESCE(sum(i.quantity * p.current_price), 0) FROM products p JOIN inventory i ON i.product_id = p.id
                                 WHERE p.active AND p.price_source = 'GROUP' AND (p.discount_group_id = g.id OR (p.discount_group_id IS NULL
                                   AND p.category_id IN (SELECT id FROM categories WHERE id = g.category_id OR parent_id = g.category_id))))
                                 AS "discountedValue"
                       FROM discount_groups g WHERE g.active ORDER BY g.current_pct DESC, g.nearest_expiration NULLS LAST""")
    active = next((g for g in groups if g["pct"] > 0), None)
    expiring = db.all("""SELECT p.id, p.name, p.image_url AS "imageUrl", c.name AS category, c.name_az AS "categoryAz",
                                p.boycott_status AS "boycottStatus", x.expiration_date AS "expirationDate",
                                (x.expiration_date - CURRENT_DATE) AS "daysLeft", x.quantity_remaining AS stock,
                                round((1 - p.current_price / p.original_price) * 100, 1)::float AS "discountPct",
                                p.current_price AS "currentPrice", p.original_price AS "originalPrice"
                         FROM inventory_batches x JOIN products p ON p.id = x.product_id JOIN categories c ON c.id = p.category_id
                         WHERE p.active AND x.quantity_remaining > 0 AND x.expiration_date BETWEEN CURRENT_DATE AND CURRENT_DATE + %(s)s
                         ORDER BY x.expiration_date, p.name LIMIT 12""", {"s": soon})
    sales = db.all("""SELECT sale_date AS date, sum(revenue)::float AS revenue, sum(quantity_sold)::int AS units,
                             bool_and(is_synthetic) AS synthetic
                      FROM historical_sales WHERE sale_date >= CURRENT_DATE - 29 GROUP BY 1 ORDER BY 1""")
    monthly = db.all("""SELECT to_char(sale_date, 'YYYY-MM') AS month, sum(revenue)::float AS revenue FROM historical_sales
                        WHERE sale_date >= date_trunc('month', CURRENT_DATE) - INTERVAL '11 months' GROUP BY 1 ORDER BY 1""")
    by_cat = db.all("""SELECT c.name, c.name_az AS "nameAz", count(p.id)::int AS products FROM categories c
                       JOIN products p ON p.category_id = c.id AND p.active GROUP BY c.id ORDER BY products DESC""")
    return {"stats": k, "activeDiscount": active, "discountGroups": groups, "expiringSoon": expiring,
            "dailySales": sales, "monthlySales": monthly, "categories": by_cat,
            "salesSynthetic": bool(sales) and all(r["synthetic"] for r in sales), "hasSales": bool(sales)}


def expiration_overview(db: Db) -> dict:
    buckets = db.one("""SELECT
          count(*) FILTER (WHERE x.expiration_date < CURRENT_DATE)::int AS expired,
          count(*) FILTER (WHERE x.expiration_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 1)::int AS "d1",
          count(*) FILTER (WHERE x.expiration_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 3)::int AS "d3",
          count(*) FILTER (WHERE x.expiration_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 7)::int AS "d7",
          count(*) FILTER (WHERE x.expiration_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 30)::int AS "d30",
          COALESCE(sum(x.quantity_remaining * COALESCE(x.unit_cost, p.cost_price)) FILTER (WHERE x.expiration_date < CURRENT_DATE), 0) AS "expiredValue",
          COALESCE(sum(x.quantity_remaining * COALESCE(x.unit_cost, p.cost_price))
                   FILTER (WHERE x.expiration_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 7), 0) AS "riskValue"
        FROM inventory_batches x JOIN products p ON p.id = x.product_id WHERE p.active AND x.quantity_remaining > 0""")
    by_cat = db.all("""SELECT c.name, c.name_az AS "nameAz",
                              count(*) FILTER (WHERE x.expiration_date < CURRENT_DATE)::int AS expired,
                              count(*) FILTER (WHERE x.expiration_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 7)::int AS "d7",
                              count(*) FILTER (WHERE x.expiration_date BETWEEN CURRENT_DATE + 8 AND CURRENT_DATE + 30)::int AS "d30"
                       FROM inventory_batches x JOIN products p ON p.id = x.product_id JOIN categories c ON c.id = p.category_id
                       WHERE p.active AND x.quantity_remaining > 0 AND x.expiration_date <= CURRENT_DATE + 30
                       GROUP BY c.id ORDER BY expired DESC, "d7" DESC""")
    history = db.all("""SELECT h.created_at AS "createdAt", h.status, h.note, p.id AS "productId", p.name AS "productName"
                        FROM product_status_history h JOIN products p ON p.id = h.product_id ORDER BY h.id DESC LIMIT 50""")
    return {"buckets": buckets, "byCategory": by_cat, "history": history}
