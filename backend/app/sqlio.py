"""SQL import / export for products, categories and the full Market AI database.

Export writes plain ``INSERT INTO ... VALUES`` files. Import NEVER executes the uploaded file: statements are parsed
by ``tabular.read_sql_tables`` (INSERT ... VALUES with literals only, allow-listed tables), validated, and written
through the normal service functions inside one database transaction - any error rolls everything back.
"""
from __future__ import annotations

import datetime as dt
import json
from decimal import Decimal

from . import discounts, excel, tabular
from .core import audit, notify
from .db import Db
from .errors import ApiError
from .products import sync_expiry
from .security import AuthUser

PRODUCT_COLS = ["id", "name", "barcode", "category_id", "category", "brand", "description", "cost_price", "original_price",
                "current_price", "min_price", "quantity", "reorder_level", "expiration_date", "image_url", "unit",
                "package_size", "boycott_status", "discount_group_id"]
CATEGORY_COLS = ["id", "parent_id", "name", "name_az", "perishable", "default_elasticity", "description", "description_az",
                 "image_url", "sort_order"]
BATCH_COLS = ["id", "product_id", "batch_code", "quantity_initial", "quantity_remaining", "expiration_date", "purchase_date",
              "unit_cost", "reference"]
GROUP_COLS = ["id", "name", "name_az", "category_id", "active", "stock_adjustment", "description"]
RULE_COLS = ["min_days", "max_days", "discount_pct"]
SETTING_PREFIXES = ("discount.", "pricing.", "expiry.", "boycott.", "inventory.", "general.", "competitor.", "store.",
                    "weather.")


def lit(v) -> str:
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, (int, float, Decimal)):
        return str(v)
    if isinstance(v, (dt.date, dt.datetime)):
        return "'" + v.isoformat()[:10] + "'"
    return "'" + str(v).replace("'", "''") + "'"


def inserts(table: str, cols: list[str], rows: list[dict], chunk: int = 200) -> str:
    out = []
    for i in range(0, len(rows), chunk):
        body = ",\n  ".join("(" + ", ".join(lit(r.get(c)) for c in cols) + ")" for r in rows[i:i + chunk])
        out.append(f"INSERT INTO {table} ({', '.join(cols)}) VALUES\n  {body};")
    return "\n".join(out)


def _header(title: str) -> str:
    return (f"-- Market AI {title}\n-- Generated {dt.datetime.now():%Y-%m-%d %H:%M}\n"
            "-- Only INSERT INTO ... VALUES statements are read when this file is imported; nothing is executed.\n\n")


# ------------------------------------------------------------------ data readers
def _products(db: Db) -> list[dict]:
    return db.all("""SELECT p.id, p.name, p.barcode, p.category_id, c.name AS category, b.name AS brand, p.description,
                            p.cost_price, p.original_price, p.current_price, p.min_price, COALESCE(i.quantity, 0) AS quantity,
                            i.reorder_level, p.expiration_date, p.image_url, p.unit, p.package_size,
                            CASE p.boycott_override WHEN 'FORCE_RESTRICTED' THEN 'RESTRICTED'
                                 WHEN 'FORCE_CLEAR' THEN 'CLEAR' END AS boycott_status, p.discount_group_id
                     FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN brands b ON b.id = p.brand_id
                     LEFT JOIN inventory i ON i.product_id = p.id WHERE p.active ORDER BY p.id""")


def _categories(db: Db) -> list[dict]:
    rows = db.all(f"SELECT {', '.join(CATEGORY_COLS)} FROM categories ORDER BY id")
    by_id, done, out = {r["id"]: r for r in rows}, set(), []

    def add(r):  # parents first, so the file can be imported in order
        if r["id"] in done:
            return
        if r["parent_id"] and r["parent_id"] in by_id:
            add(by_id[r["parent_id"]])
        done.add(r["id"])
        out.append(r)
    for r in rows:
        add(r)
    return out


def export_products(db: Db) -> str:
    return _header("products") + inserts("products", PRODUCT_COLS, _products(db)) + "\n"


def export_categories(db: Db) -> str:
    return _header("categories") + inserts("categories", CATEGORY_COLS, _categories(db)) + "\n"


def _schema_comment(db: Db) -> str:
    tables = ["categories", "discount_rules", "discount_groups", "products", "inventory_batches", "app_settings"]
    lines = ["-- Schema reference (comment only - the schema itself is created by the Market AI migrations):"]
    for t in tables:
        cols = db.all("""SELECT column_name, data_type, is_nullable FROM information_schema.columns
                         WHERE table_schema = 'public' AND table_name = %(t)s ORDER BY ordinal_position""", {"t": t})
        lines.append(f"--   {t}(" + ", ".join(f"{c['column_name']} {c['data_type']}{'' if c['is_nullable'] == 'YES' else ' NOT NULL'}"
                                            for c in cols) + ")")
    return "\n".join(lines) + "\n\n"


def export_full(db: Db) -> str:
    settings = [r for r in db.all("SELECT setting_key, setting_value FROM app_settings ORDER BY setting_key")
                if r["setting_key"].startswith(SETTING_PREFIXES)]
    parts = [_header("full database"), _schema_comment(db),
             "-- categories", inserts("categories", CATEGORY_COLS, _categories(db)),
             "-- discount rules", inserts("discount_rules", RULE_COLS,
                                          db.all("SELECT min_days, max_days, discount_pct FROM discount_rules ORDER BY min_days")),
             "-- discount groups", inserts("discount_groups", GROUP_COLS,
                                           db.all(f"SELECT {', '.join(GROUP_COLS)} FROM discount_groups ORDER BY id")),
             "-- products (boycott_status = manual admin status; empty = automatic check)",
             inserts("products", PRODUCT_COLS, _products(db)),
             "-- inventory batches", inserts("inventory_batches", BATCH_COLS,
                                             db.all(f"""SELECT {', '.join('b.' + c for c in BATCH_COLS)} FROM inventory_batches b
                                                       JOIN products p ON p.id = b.product_id WHERE p.active
                                                       AND b.quantity_remaining > 0 ORDER BY b.id""")),
             "-- settings (no secrets are stored in this table)",
             inserts("app_settings", ["setting_key", "setting_value"], settings)]
    return "\n".join(p for p in parts if p) + "\n"


def template(kind: str) -> str:
    soon = (dt.date.today() + dt.timedelta(days=10)).isoformat()
    if kind == "products":
        return (_header("products template")
                + "-- id: empty (NULL) creates a new product; an existing id updates it. category: name or use category_id.\n"
                + inserts("products", PRODUCT_COLS, [{"id": None, "name": "Pasteurized Milk 1L", "barcode": "4760000000011",
                                                      "category": "Dairy", "brand": "Example Dairy", "cost_price": 1.30,
                                                      "original_price": 2.00, "quantity": 48, "reorder_level": 10,
                                                      "expiration_date": soon, "unit": "L", "package_size": 1}]) + "\n")
    if kind == "categories":
        return (_header("categories template") + "-- parent_id: NULL for a top-level category.\n"
                + inserts("categories", CATEGORY_COLS, [
                    {"id": 100, "parent_id": None, "name": "Organic", "name_az": "Orqanik", "perishable": True,
                     "default_elasticity": 1.5, "description": "Organic products", "description_az": "Orqanik məhsullar"},
                    {"id": 101, "parent_id": 100, "name": "Organic Vegetables", "name_az": "Orqanik tərəvəz",
                     "perishable": True, "default_elasticity": 1.8}]) + "\n")
    if kind == "full":
        return (template("categories").replace("Market AI categories template", "Market AI full database template")
                + "\n" + inserts("discount_rules", RULE_COLS, [{"min_days": 0, "max_days": 1, "discount_pct": 30},
                                                                {"min_days": 2, "max_days": 3, "discount_pct": 20}])
                + "\n" + inserts("discount_groups", GROUP_COLS, [{"id": 100, "name": "Organic", "name_az": "Orqanik",
                                                                   "category_id": 100, "active": True, "stock_adjustment": True}])
                + "\n" + template("products").split("\n\n", 1)[1]
                + inserts("inventory_batches", BATCH_COLS, [{"id": None, "product_id": None, "batch_code": "B-0001",
                                                             "quantity_initial": 48, "quantity_remaining": 48,
                                                             "expiration_date": soon, "purchase_date": dt.date.today(),
                                                             "unit_cost": 1.30, "reference": "INV-1"}])
                + "\n-- inventory_batches.product_id must reference a product id that exists (or is created above).\n")
    raise ApiError.not_found("Template")


def record_export(db: Db, kind: str, fmt: str, rows: int, actor: AuthUser | None, filters: dict | None = None) -> None:
    db.exec("""INSERT INTO export_history (export_type, format, row_count, filters, user_id)
               VALUES (%(k)s, %(f)s, %(n)s, %(fl)s, %(u)s)""",
            {"k": kind, "f": fmt, "n": rows, "fl": json.dumps(filters or {}, default=str), "u": actor.id if actor else None})


# ------------------------------------------------------------------ import
def _parse(content: bytes, allowed: set[str]) -> dict:
    try:
        return tabular.read_sql_tables(content, allowed)
    except tabular.TableError as exc:
        raise ApiError.bad(str(exc), "The SQL file could not be read")


def _dicts(headers, rows) -> list[dict]:
    hs = [h.lower() for h in headers]
    return [dict(zip(hs, r)) for r in rows]


def import_products_sql(db: Db, filename: str, content: bytes, commit: bool, actor: AuthUser, can_boycott: bool) -> dict:
    """products SQL -> the validated product import (same rules as Excel), IDs preserved."""
    from .importexport import import_products
    tables = _parse(content, {"products"})
    headers, rows = tables["products"]
    cats = {r["id"]: r["name"] for r in db.all("SELECT id, name FROM categories")}
    recs = _dicts(headers, rows)
    for r in recs:
        if not r.get("category") and r.get("category_id") is not None:
            r["category"] = cats.get(int(r["category_id"]), f"#{r['category_id']}")
    cols = ["product_id" if c == "id" else c for c in PRODUCT_COLS if c not in ("category_id", "discount_group_id")]
    src = [c if c != "product_id" else "id" for c in cols]
    xlsx = tabular.to_xlsx(cols, [tuple(r.get(c) for c in src) for r in recs])
    return import_products(db, (filename or "products.sql") + ".xlsx", xlsx, commit, actor, can_boycott=can_boycott,
                           source="PRODUCTS_SQL") | {"fileName": filename}


def _upsert_categories(db: Db, recs: list[dict]) -> tuple[int, int, list[dict]]:
    created = updated = 0
    errors = []
    ids = {r["id"] for r in db.all("SELECT id FROM categories")} | {int(r["id"]) for r in recs if r.get("id") is not None}
    for n, r in enumerate(recs, start=1):
        name, name_az = (r.get("name") or "").strip(), (r.get("name_az") or r.get("name") or "").strip()
        if not name:
            errors.append({"row": n, "code": "NAME_REQUIRED"})
            continue
        parent = int(r["parent_id"]) if r.get("parent_id") not in (None, "") else None
        if parent is not None and parent not in ids:
            errors.append({"row": n, "code": "UNKNOWN_PARENT"})
            continue
        cid = int(r["id"]) if r.get("id") not in (None, "") else None
        if cid is not None and parent == cid:
            errors.append({"row": n, "code": "OWN_PARENT"})
            continue
        p = {"id": cid, "par": parent, "n": name, "a": name_az, "per": r.get("perishable") in (True, 1, "1", "true", "TRUE", None),
             "el": float(r.get("default_elasticity") or 1.5), "d": r.get("description"), "da": r.get("description_az"),
             "img": r.get("image_url"), "so": int(r.get("sort_order") or 0)}
        clash = db.val("SELECT id FROM categories WHERE lower(name) = lower(%(n)s) AND id <> COALESCE(%(id)s, -1)", p)
        if clash:
            errors.append({"row": n, "code": "NAME_TAKEN", "name": name})
            continue
        if cid is not None and db.val("SELECT 1 FROM categories WHERE id = %(id)s", p):
            db.exec("""UPDATE categories SET parent_id = %(par)s, name = %(n)s, name_az = %(a)s, perishable = %(per)s,
                       default_elasticity = %(el)s, description = %(d)s, description_az = %(da)s,
                       image_url = COALESCE(%(img)s, image_url), sort_order = %(so)s, updated_at = now() WHERE id = %(id)s""", p)
            updated += 1
        else:
            db.exec("""INSERT INTO categories (id, parent_id, name, name_az, perishable, default_elasticity, description,
                         description_az, image_url, sort_order)
                       VALUES (COALESCE(%(id)s, nextval(pg_get_serial_sequence('categories', 'id'))), %(par)s, %(n)s, %(a)s,
                         %(per)s, %(el)s, %(d)s, %(da)s, %(img)s, %(so)s)""", p)
            created += 1
    db.val("SELECT setval(pg_get_serial_sequence('categories', 'id'), GREATEST((SELECT max(id) FROM categories), 1))")
    _check_cycles(db)
    return created, updated, errors


def _check_cycles(db: Db) -> None:
    bad = db.val("""WITH RECURSIVE up(id, parent_id, depth) AS (
                      SELECT id, parent_id, 0 FROM categories
                      UNION ALL SELECT up.id, c.parent_id, depth + 1 FROM up JOIN categories c ON c.id = up.parent_id
                      WHERE depth < 20)
                    SELECT count(*) FROM up WHERE depth >= 20""")
    if bad:
        raise ApiError.bad("CATEGORY_CYCLE", "Category parents form a loop")


def import_categories_sql(db: Db, filename: str, content: bytes, commit: bool, actor: AuthUser) -> dict:
    headers, rows = _parse(content, {"categories"})["categories"]
    recs = _dicts(headers, rows)
    created, updated, errors = _upsert_categories(db, recs)
    if not commit or errors:
        db.conn.rollback() if hasattr(db.conn, "rollback") else None
    if commit and not errors:
        audit(db, actor, "CATEGORIES_IMPORTED", "IMPORT", filename, {"created": created, "updated": updated})
    return {"fileName": filename, "totalRows": len(recs), "created": created if commit and not errors else 0,
            "updated": updated if commit and not errors else 0, "wouldCreate": created, "wouldUpdate": updated,
            "errors": errors, "committed": bool(commit and not errors)}


def import_full(db: Db, filename: str, content: bytes, commit: bool, confirm_overwrite: bool, actor: AuthUser) -> dict:
    """Full database file: categories, discount rules + groups, products, batches, settings - all or nothing."""
    tables = _parse(content, tabular.ALLOWED_TABLES)
    counts = {t: len(v[1]) for t, v in tables.items()}
    existing = db.val("SELECT count(*) FROM products WHERE active")
    if commit and existing and not confirm_overwrite:
        raise ApiError.conflict("CONFIRM_OVERWRITE", "The database already has products: confirm the overwrite")
    report = {"fileName": filename, "tables": counts, "committed": False, "errors": [], "existingProducts": existing}
    if not commit:
        return report
    with discounts.deferred(db, actor, "IMPORT"):
        if "categories" in tables:
            c, u, errs = _upsert_categories(db, _dicts(*tables["categories"]))
            report["categories"] = {"created": c, "updated": u}
            if errs:
                raise ApiError.bad("CATEGORY_ERRORS", f"{len(errs)} category rows are invalid: {errs[:5]}")
        if "discount_rules" in tables:
            recs = _dicts(*tables["discount_rules"])
            discounts.save_rules(db, [{"minDays": r["min_days"], "maxDays": r.get("max_days"), "discountPct": r["discount_pct"]}
                                      for r in recs], actor)
        if "discount_groups" in tables:
            for r in _dicts(*tables["discount_groups"]):
                gid = int(r["id"]) if r.get("id") is not None else None
                if gid is not None and not db.val("SELECT 1 FROM discount_groups WHERE id = %(i)s", {"i": gid}):
                    db.exec("""INSERT INTO discount_groups (id, name, name_az, category_id) VALUES (%(i)s, %(n)s, %(a)s, NULL)""",
                            {"i": gid, "n": r["name"], "a": r.get("name_az") or r["name"]})
                    db.val("SELECT setval(pg_get_serial_sequence('discount_groups', 'id'), (SELECT max(id) FROM discount_groups))")
                db.exec("UPDATE discount_groups SET category_id = NULL WHERE category_id = %(c)s AND id <> COALESCE(%(i)s, -1)",
                        {"c": r.get("category_id"), "i": gid})
                discounts.save_group(db, gid, {"name": r["name"], "nameAz": r.get("name_az") or r["name"],
                                               "categoryId": r.get("category_id"),
                                               "active": r.get("active") in (True, 1, "1", "true", None),
                                               "stockAdjustment": r.get("stock_adjustment") in (True, 1, "1", "true", None),
                                               "description": r.get("description")}, actor)
        batch_products = {int(r["product_id"]) for r in _dicts(*tables["inventory_batches"])} if "inventory_batches" in tables else set()
        if "products" in tables:
            headers, rows = tables["products"]
            # products listed with explicit batches: stock comes from the batches, not from the quantity column
            recs = _dicts(headers, rows)
            for r in recs:
                if r.get("id") is not None and int(r["id"]) in batch_products:
                    r["quantity"] = 0
            sql = inserts("products", list(recs[0].keys()), recs).encode() if recs else b""
            res = import_products_sql(db, filename, sql, True, actor, can_boycott=True) if recs else {"errorRows": 0}
            if res.get("errorRows"):
                bad = [r for r in res["rows"] if not r["valid"]][:5]
                raise ApiError.bad("PRODUCT_ERRORS", f"{res['errorRows']} product rows are invalid: "
                                   + "; ".join(f"row {r['row']}: {[e['code'] for e in r['errors']]}" for r in bad))
            for r in recs:
                if r.get("discount_group_id") is not None and r.get("id") is not None:
                    db.exec("UPDATE products SET discount_group_id = %(g)s WHERE id = %(p)s",
                            {"g": int(r["discount_group_id"]), "p": int(r["id"])})
            report["products"] = {"created": res.get("created", 0), "updated": res.get("updated", 0)}
        if "inventory_batches" in tables:
            report["batches"] = _replace_batches(db, _dicts(*tables["inventory_batches"]), actor)
        if "app_settings" in tables:
            from .core import update_setting
            for r in _dicts(*tables["app_settings"]):
                k = r.get("setting_key")
                if k and k.startswith(SETTING_PREFIXES) and db.val("SELECT 1 FROM app_settings WHERE setting_key = %(k)s", {"k": k}):
                    update_setting(db, k, str(r.get("setting_value")), actor)
    report["committed"] = True
    audit(db, actor, "FULL_DATABASE_IMPORTED", "IMPORT", filename, counts)
    notify(db, "IMPORT_SUCCESS", "INFO", None, None, f"Database import completed: {filename}",
           f"Verilənlər bazası idxalı tamamlandı: {filename}",
           ", ".join(f"{k}: {v}" for k, v in counts.items()), ", ".join(f"{k}: {v}" for k, v in counts.items()))
    return report


def _replace_batches(db: Db, recs: list[dict], actor: AuthUser) -> dict:
    by_product: dict[int, list[dict]] = {}
    for r in recs:
        if r.get("product_id") is None:
            raise ApiError.bad("BATCH_PRODUCT_REQUIRED", "Every batch needs a product_id")
        by_product.setdefault(int(r["product_id"]), []).append(r)
    n = 0
    for pid, rows in by_product.items():
        if not db.val("SELECT 1 FROM products WHERE id = %(p)s", {"p": pid}):
            raise ApiError.bad("BATCH_UNKNOWN_PRODUCT", f"Batch for unknown product {pid}")
        before = db.val("SELECT COALESCE(quantity, 0) FROM inventory WHERE product_id = %(p)s", {"p": pid}) or 0
        db.exec("UPDATE inventory_batches SET quantity_remaining = 0 WHERE product_id = %(p)s", {"p": pid})
        total = 0
        for r in rows:
            rem = int(r.get("quantity_remaining") if r.get("quantity_remaining") is not None else r.get("quantity_initial") or 0)
            ini = max(int(r.get("quantity_initial") or rem), rem)
            if rem < 0:
                raise ApiError.bad("BATCH_NEGATIVE", "Batch quantity cannot be negative")
            code = r.get("batch_code") or f"IMP-{pid}-{n}"
            db.exec("""INSERT INTO inventory_batches (product_id, batch_code, quantity_initial, quantity_remaining, expiration_date,
                         purchase_date, unit_cost, reference)
                       VALUES (%(p)s, %(c)s, %(i)s, %(r)s, %(e)s, COALESCE(%(pd)s::date, CURRENT_DATE), %(u)s, %(ref)s)
                       ON CONFLICT (product_id, batch_code) DO UPDATE SET quantity_initial = EXCLUDED.quantity_initial,
                         quantity_remaining = EXCLUDED.quantity_remaining, expiration_date = EXCLUDED.expiration_date,
                         unit_cost = EXCLUDED.unit_cost, reference = EXCLUDED.reference""",
                    {"p": pid, "c": code, "i": ini, "r": rem, "e": r.get("expiration_date"), "pd": r.get("purchase_date"),
                     "u": r.get("unit_cost"), "ref": r.get("reference")})
            total += rem
            n += 1
        db.exec("UPDATE inventory SET quantity = %(q)s, updated_at = now() WHERE product_id = %(p)s", {"q": total, "p": pid})
        if total != before:
            db.exec("""INSERT INTO inventory_transactions (product_id, type, quantity_change, quantity_before, quantity_after,
                         reference, note, user_id) VALUES (%(p)s, 'IMPORT', %(d)s, %(b)s, %(a)s, 'FULL-DB-IMPORT',
                         'Batches replaced by database import', %(u)s)""",
                    {"p": pid, "d": total - before, "b": before, "a": total, "u": actor.id})
        sync_expiry(db, pid)
    return {"batches": n, "products": len(by_product)}


__all__ = ["export_products", "export_categories", "export_full", "template", "import_products_sql",
           "import_categories_sql", "import_full", "record_export", "excel"]
