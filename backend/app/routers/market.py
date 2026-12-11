"""Market AI endpoints: categories, discount engine, batches & expiration, reports, dashboard, SQL import/export,
Power BI, bulk product actions, roles."""
from __future__ import annotations

import datetime as dt
import json
from typing import Literal, Optional

from fastapi import APIRouter, Body, Depends, File, Form, Query, Response, UploadFile

from .. import categories as cats
from .. import discounts, images, powerbi, reports, sqlio
from .. import importexport as ie
from .. import products as prod
from ..core import audit
from ..db import Db, get_db
from ..errors import ApiError
from ..security import AuthUser, current_user, has_perm, permissions_of, require_perm as P
from .deps import xlsx

cat = APIRouter(prefix="/api/categories", tags=["categories"])
disc = APIRouter(prefix="/api/discounts", tags=["discounts"])
inv = APIRouter(prefix="/api/inventory", tags=["inventory"])
exp = APIRouter(prefix="/api/expiration", tags=["expiration"])
rep = APIRouter(prefix="/api/reports", tags=["reports"])
dash = APIRouter(prefix="/api/dashboard", tags=["dashboard"])
sql = APIRouter(prefix="/api/sql", tags=["sql"])
pbi = APIRouter(prefix="/api/powerbi", tags=["powerbi"])
prods = APIRouter(prefix="/api/products", tags=["products"])
misc = APIRouter(prefix="/api", tags=["admin"])

MAX_UPLOAD = 20 * 1024 * 1024


def _sql_file(name: str, text: str) -> Response:
    return Response(text.encode("utf-8"), media_type="application/sql",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


# ---------------------------------------------------------------- categories
@cat.get("")
def list_categories(q: Optional[str] = None, parentId: Optional[int] = None, topOnly: bool = False,
                    _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return cats.list_all(db, q, parentId, topOnly)


@cat.get("/{cid}")
def get_category(cid: int, _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return cats.get(db, cid)


@cat.post("", status_code=201)
def create_category(body: dict = Body(...), user: AuthUser = Depends(P("categories.write")), db: Db = Depends(get_db)):
    return cats.create(db, body, user)


@cat.put("/{cid}")
def update_category(cid: int, body: dict = Body(...), user: AuthUser = Depends(P("categories.write")),
                    db: Db = Depends(get_db)):
    return cats.update(db, cid, body, user)


@cat.delete("/{cid}", status_code=204)
def delete_category(cid: int, user: AuthUser = Depends(P("categories.write")), db: Db = Depends(get_db)):
    cats.delete(db, cid, user)
    return Response(status_code=204)


@cat.post("/{cid}/image")
def category_image(cid: int, file: UploadFile = File(...), user: AuthUser = Depends(P("categories.write")),
                   db: Db = Depends(get_db)):
    return cats.set_image(db, cid, images.store(file.file.read(images.MAX_BYTES + 1)), user)


@cat.post("/{cid}/assign")
def assign_products(cid: int, body: dict = Body(...), user: AuthUser = Depends(P("categories.write")),
                    db: Db = Depends(get_db)):
    return {"updated": cats.assign(db, cid, body.get("productIds") or [], user)}


# ---------------------------------------------------------------- products: bulk + filtered export
@prods.post("/bulk")
def bulk(body: dict = Body(...), user: AuthUser = Depends(P("products.write")), db: Db = Depends(get_db)):
    return {"updated": prod.bulk_update(db, body.get("ids") or [], body.get("changes") or {}, user)}


@prods.post("/bulk-delete")
def bulk_delete(body: dict = Body(...), user: AuthUser = Depends(P("products.delete")), db: Db = Depends(get_db)):
    ids = [int(x) for x in body.get("ids") or []][:5000]
    for i in ids:
        prod.delete_product(db, i, user)
    return {"deleted": len(ids)}


def _product_filters(q, categoryId, expiration, boycottStatus, stock, discount, expiresWithin):
    return dict(q=q, category_id=categoryId, expiration=expiration, boycott_status=boycottStatus, stock=stock,
                discount=discount, expires_within=expiresWithin)


@prods.get("/ids")
def product_ids(q: Optional[str] = None, categoryId: Optional[int] = None, expiration: Optional[str] = None,
                boycottStatus: Optional[str] = None, stock: Optional[str] = None, discount: Optional[str] = None,
                expiresWithin: Optional[int] = None, _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return prod.search(db, sort="name", direction="asc", page=0, size=10000, ids_only=True,
                       **_product_filters(q, categoryId, expiration, boycottStatus, stock, discount, expiresWithin))


@prods.get("/export")
def export_products(format: Literal["xlsx", "csv"] = "xlsx", lang: Literal["az", "en"] = "az", q: Optional[str] = None,
                    categoryId: Optional[int] = None, expiration: Optional[str] = None, boycottStatus: Optional[str] = None,
                    stock: Optional[str] = None, discount: Optional[str] = None, expiresWithin: Optional[int] = None,
                    user: AuthUser = Depends(P("export.data")), db: Db = Depends(get_db)):
    f = _product_filters(q, categoryId, expiration, boycottStatus, stock, discount, expiresWithin)
    page = prod.search(db, sort="name", direction="asc", page=0, size=200, **f)
    items = list(page["content"])
    for n in range(1, page["totalPages"]):
        items += prod.search(db, sort="name", direction="asc", page=n, size=200, **f)["content"]
    az = lang == "az"
    keys = [("id", "ID", "ID"), ("name", "Product name", "Məhsul adı"), ("barcode", "Barcode", "Barkod"),
            ("category", "Category", "Kateqoriya"), ("costPrice", "Purchase price", "Alış qiyməti"),
            ("originalPrice", "Selling price", "Satış qiyməti"), ("discountPct", "Discount %", "Endirim %"),
            ("currentPrice", "Discounted price", "Endirimli qiymət"), ("stock", "Stock quantity", "Stok miqdarı"),
            ("reorderLevel", "Minimum stock", "Minimum stok"), ("expirationDate", "Expiration date", "Son istifadə tarixi"),
            ("boycott", "Boycott status", "Boykot statusu"), ("imageUrl", "Product image URL", "Şəkil URL"),
            ("description", "Description", "Təsvir")]
    rows = [{**{k: (float(v) if hasattr(v, "quantize") else v.isoformat() if hasattr(v, "isoformat") else v)
                for k, v in i.items() if k in dict((a, 1) for a, _, _ in keys)},
             "category": i["categoryNameAz"] if az else i["categoryName"], "boycott": i["boycott"]["status"],
             "is_boycott": i["boycott"]["status"] in ("RESTRICTED", "FLAGGED"), "is_review": i["boycott"]["status"] == "UNDER_REVIEW"}
            for i in items]
    sqlio.record_export(db, "PRODUCTS", format, len(rows), user, {k: v for k, v in f.items() if v is not None})
    stamp = dt.date.today().isoformat()
    if format == "csv":
        import csv
        import io
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow([az and a or e for _, e, a in keys])
        for r in rows:
            w.writerow([r.get(k) for k, _, _ in keys])
        return Response(("﻿" + buf.getvalue()).encode(), media_type="text/csv",
                        headers={"Content-Disposition": f'attachment; filename="market-ai-products-{stamp}.csv"'})
    from .. import excel
    cols = [{"key": k, "header": a if az else e} for k, e, a in keys]
    return xlsx(excel.export_table("Products", cols, rows, {"column": "name", "flag": "is_boycott"}),
                f"market-ai-products-{stamp}.xlsx")


# ---------------------------------------------------------------- discount engine
@disc.get("")
def discount_overview(_: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return discounts.overview(db)


@disc.post("/run")
def run_engine(user: AuthUser = Depends(P("discounts.manage")), db: Db = Depends(get_db)):
    return discounts.run(db, "MANUAL", user)


@disc.get("/history")
def discount_history(groupId: Optional[int] = None, limit: int = 200, _: AuthUser = Depends(P("catalog.read")),
                     db: Db = Depends(get_db)):
    return discounts.history(db, groupId, limit)


@disc.put("/rules")
def put_rules(body: list = Body(...), user: AuthUser = Depends(P("discounts.manage")), db: Db = Depends(get_db)):
    return discounts.save_rules(db, body, user)


@disc.post("/groups", status_code=201)
def create_group(body: dict = Body(...), user: AuthUser = Depends(P("discounts.manage")), db: Db = Depends(get_db)):
    return discounts.save_group(db, None, body, user)


@disc.put("/groups/{gid}")
def update_group(gid: int, body: dict = Body(...), user: AuthUser = Depends(P("discounts.manage")), db: Db = Depends(get_db)):
    return discounts.save_group(db, gid, body, user)


@disc.delete("/groups/{gid}", status_code=204)
def delete_group(gid: int, user: AuthUser = Depends(P("discounts.manage")), db: Db = Depends(get_db)):
    discounts.delete_group(db, gid, user)
    return Response(status_code=204)


# ---------------------------------------------------------------- batches & expiration
@inv.get("/batches")
def list_batches(productId: Optional[int] = None, status: Optional[Literal["SELLABLE", "EXPIRED", "OPEN"]] = "OPEN",
                 days: Optional[int] = None, _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return prod.batches(db, productId, status, days)


@inv.put("/batches/{bid}")
def update_batch(bid: int, body: dict = Body(...), user: AuthUser = Depends(P("inventory.write")), db: Db = Depends(get_db)):
    b = db.one("SELECT product_id, expiration_date FROM inventory_batches WHERE id = %(id)s", {"id": bid})
    if b is None:
        raise ApiError.not_found("Batch")
    try:
        new = dt.date.fromisoformat(body["expirationDate"]) if body.get("expirationDate") else None
    except ValueError:
        raise ApiError.bad("INVALID_DATE", "Invalid date")
    db.exec("UPDATE inventory_batches SET expiration_date = %(e)s, reference = COALESCE(%(r)s, reference) WHERE id = %(id)s",
            {"e": new, "r": body.get("reference"), "id": bid})
    prod.sync_expiry(db, b["product_id"])
    audit(db, user, "BATCH_UPDATED", "BATCH", bid, {"from": b["expiration_date"], "to": new})
    discounts.recalculate_for_product(db, b["product_id"])
    return prod.batches(db, b["product_id"], "OPEN")


@exp.post("/write-off")
def write_off_all(user: AuthUser = Depends(P("inventory.write")), db: Db = Depends(get_db)):
    """Writes off every expired batch (expired stock is never sold) - one stock movement per product."""
    ids = [r["product_id"] for r in db.all("""SELECT DISTINCT product_id FROM inventory_batches
                                              WHERE quantity_remaining > 0 AND expiration_date < CURRENT_DATE""")]
    units = 0
    for pid in ids:
        before = db.val("SELECT COALESCE(sum(quantity_remaining), 0) FROM inventory_batches WHERE product_id = %(p)s", {"p": pid})
        prod.write_off_expired(db, pid, user)
        after = db.val("SELECT COALESCE(sum(quantity_remaining), 0) FROM inventory_batches WHERE product_id = %(p)s", {"p": pid})
        units += int(before) - int(after)
    return {"products": len(ids), "units": units}


@exp.get("")
def expiration(_: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return reports.expiration_overview(db)


# ---------------------------------------------------------------- reports + dashboard
@rep.get("/{kind}")
def report(kind: str, from_: Optional[dt.date] = Query(None, alias="from"), to: Optional[dt.date] = None,
           productId: Optional[int] = None, categoryId: Optional[int] = None, groupId: Optional[int] = None,
           boycott: Optional[str] = None, days: Optional[int] = None, _: AuthUser = Depends(P("reports.read")),
           db: Db = Depends(get_db)):
    return reports.run(db, kind, {"from": from_, "to": to, "productId": productId, "categoryId": categoryId,
                                  "groupId": groupId, "boycott": boycott, "days": days})


@rep.get("/{kind}/export")
def report_export(kind: str, lang: Literal["az", "en"] = "az", from_: Optional[dt.date] = Query(None, alias="from"),
                  to: Optional[dt.date] = None, productId: Optional[int] = None, categoryId: Optional[int] = None,
                  groupId: Optional[int] = None, boycott: Optional[str] = None, days: Optional[int] = None,
                  user: AuthUser = Depends(P("export.data")), db: Db = Depends(get_db)):
    f = {"from": from_, "to": to, "productId": productId, "categoryId": categoryId, "groupId": groupId, "boycott": boycott,
         "days": days}
    content, n = reports.export_xlsx(db, kind, f, lang)
    sqlio.record_export(db, f"REPORT_{kind.upper()}", "xlsx", n, user, f)
    return xlsx(content, f"market-ai-{kind}-{dt.date.today().isoformat()}.xlsx")


@dash.get("/overview")
def market_ai_dashboard(_: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return reports.dashboard(db)


# ---------------------------------------------------------------- SQL import / export
@sql.get("/templates/{kind}")
def sql_template(kind: Literal["products", "categories", "full"], _: AuthUser = Depends(P("catalog.read"))):
    name = {"products": "products_template.sql", "categories": "categories_template.sql",
            "full": "full_database_template.sql"}[kind]
    return _sql_file(name, sqlio.template(kind))


@sql.get("/export/products")
def sql_export_products(user: AuthUser = Depends(P("export.data")), db: Db = Depends(get_db)):
    text = sqlio.export_products(db)
    sqlio.record_export(db, "PRODUCTS_SQL", "sql", text.count("\n  ("), user)
    return _sql_file(f"market-ai-products-{dt.date.today().isoformat()}.sql", text)


@sql.get("/export/categories")
def sql_export_categories(user: AuthUser = Depends(P("export.data")), db: Db = Depends(get_db)):
    text = sqlio.export_categories(db)
    sqlio.record_export(db, "CATEGORIES_SQL", "sql", text.count("\n  ("), user)
    return _sql_file(f"market-ai-categories-{dt.date.today().isoformat()}.sql", text)


@sql.get("/export/full")
def sql_export_full(user: AuthUser = Depends(P("database.export")), db: Db = Depends(get_db)):
    text = sqlio.export_full(db)
    sqlio.record_export(db, "FULL_DATABASE_SQL", "sql", text.count("\n  ("), user)
    audit(db, user, "FULL_DATABASE_EXPORTED", "DATABASE", None, {})
    return _sql_file(f"market-ai-full-database-{dt.date.today().isoformat()}.sql", text)


@sql.post("/import/products")
def sql_import_products(file: UploadFile = File(...), commit: bool = False, user: AuthUser = Depends(P("import.data")),
                        db: Db = Depends(get_db)):
    return sqlio.import_products_sql(db, file.filename, file.file.read(MAX_UPLOAD + 1), commit, user,
                                     has_perm(db, user, "boycott.manage"))


@sql.post("/import/categories")
def sql_import_categories(file: UploadFile = File(...), commit: bool = False,
                          user: AuthUser = Depends(P("import.data", "categories.write")), db: Db = Depends(get_db)):
    return sqlio.import_categories_sql(db, file.filename, file.file.read(MAX_UPLOAD + 1), commit, user)


@sql.post("/import/full")
def sql_import_full(file: UploadFile = File(...), commit: bool = False, confirmOverwrite: bool = False,
                    user: AuthUser = Depends(P("database.import")), db: Db = Depends(get_db)):
    return sqlio.import_full(db, file.filename, file.file.read(MAX_UPLOAD + 1), commit, confirmOverwrite, user)


@misc.get("/export/history")
def export_history(_: AuthUser = Depends(P("export.data")), db: Db = Depends(get_db)):
    return db.all("""SELECT h.id, h.export_type AS "exportType", h.format, h.row_count AS "rowCount", h.created_at AS "createdAt",
                            u.full_name AS "userName"
                     FROM export_history h LEFT JOIN users u ON u.id = h.user_id ORDER BY h.id DESC LIMIT 100""")


# ---------------------------------------------------------------- Excel import with column mapping
@misc.post("/import/headers")
def import_headers(file: UploadFile = File(...), _: AuthUser = Depends(P("import.data"))):
    return ie.file_headers(file.filename, file.file.read(MAX_UPLOAD + 1))


@misc.post("/import/products/mapped")
def import_mapped(file: UploadFile = File(...), mapping: str = Form("{}"), commit: bool = False,
                  user: AuthUser = Depends(P("import.data")), db: Db = Depends(get_db)):
    try:
        m = json.loads(mapping or "{}")
    except ValueError:
        raise ApiError.bad("INVALID_MAPPING", "Column mapping is not valid JSON")
    if not isinstance(m, dict):
        raise ApiError.bad("INVALID_MAPPING", "Column mapping must be an object")
    return ie.import_products(db, file.filename, file.file.read(MAX_UPLOAD + 1), commit, user, mapping=m,
                              can_boycott=has_perm(db, user, "boycott.manage"))


@misc.get("/roles")
def roles(_: AuthUser = Depends(P("users.manage")), db: Db = Depends(get_db)):
    return [{"name": r["name"], "description": r["description"], "permissions": sorted(permissions_of(db, r["name"]))}
            for r in db.all("SELECT name, description FROM roles ORDER BY id")]


@misc.get("/me/permissions")
def my_permissions(user: AuthUser = Depends(current_user), db: Db = Depends(get_db)):
    return {"role": user.role, "permissions": sorted(permissions_of(db, user.role))}


# ---------------------------------------------------------------- Power BI
@pbi.get("/status")
def pbi_status(_: AuthUser = Depends(P("reports.read"))):
    return powerbi.status()


@pbi.get("/embed/{key}")
def pbi_embed(key: str, user: AuthUser = Depends(P("reports.read")), db: Db = Depends(get_db)):
    return powerbi.embed(db, key, user)


@pbi.post("/refresh/{key}")
def pbi_refresh(key: str, user: AuthUser = Depends(P("reports.read", "powerbi.manage")), db: Db = Depends(get_db)):
    return powerbi.refresh_dataset(db, key, user)
