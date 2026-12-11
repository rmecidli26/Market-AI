"""/api/catalog, /api/products, /api/inventory, /api/sales, /api/files"""
from __future__ import annotations

import datetime as dt
from typing import Optional

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile
from fastapi.responses import FileResponse

from .. import competitors, images
from .. import products as svc
from ..core import audit
from ..db import Db, get_db
from ..errors import ApiError
from ..schemas import AdjustRequest, CategoryRequest, IncomingRequest, ProductRequest, SaleRequest, SupplierRequest
from ..security import AuthUser, current_user, require_perm as P

catalog = APIRouter(prefix="/api/catalog", tags=["catalog"])
products = APIRouter(prefix="/api/products", tags=["products"])
inventory = APIRouter(prefix="/api/inventory", tags=["inventory"])
sales = APIRouter(prefix="/api/sales", tags=["sales"])
files = APIRouter(tags=["files"])


# ---------------------------------------------------------------- catalogue
@catalog.get("/categories")
def categories(_: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return svc.categories(db)


@catalog.post("/categories", status_code=201)
def create_category(r: CategoryRequest, user: AuthUser = Depends(P("categories.write")), db: Db = Depends(get_db)):
    if db.val("SELECT id FROM categories WHERE lower(name) = lower(%(n)s)", {"n": r.name.strip()}):
        raise ApiError.conflict("CATEGORY_EXISTS", "Category already exists")
    cid = db.val("""INSERT INTO categories (name, name_az, perishable, default_elasticity)
                    VALUES (%(n)s, %(a)s, %(p)s, COALESCE(%(e)s, 1.5)) RETURNING id""",
                 {"n": r.name.strip(), "a": r.nameAz.strip(), "p": r.perishable, "e": r.defaultElasticity})
    audit(db, user, "CATEGORY_CREATED", "CATEGORY", cid, {"name": r.name})
    return next(c for c in svc.categories(db) if c["id"] == cid)


@catalog.get("/brands")
def brands(_: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return db.all('SELECT id, name, parent_company AS "parentCompany" FROM brands ORDER BY name')


@catalog.get("/suppliers")
def suppliers(_: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return db.all('SELECT id, name, contact_email AS "contactEmail", phone FROM suppliers ORDER BY name')


@catalog.post("/suppliers", status_code=201)
def create_supplier(r: SupplierRequest, user: AuthUser = Depends(P("products.write")), db: Db = Depends(get_db)):
    sid = svc.find_or_create_supplier(db, r.name)
    db.exec("UPDATE suppliers SET contact_email = COALESCE(%(e)s, contact_email), phone = COALESCE(%(p)s, phone) WHERE id = %(id)s",
            {"e": r.contactEmail, "p": r.phone, "id": sid})
    audit(db, user, "SUPPLIER_SAVED", "SUPPLIER", sid, {"name": r.name})
    return db.one('SELECT id, name, contact_email AS "contactEmail", phone FROM suppliers WHERE id = %(id)s', {"id": sid})


# ---------------------------------------------------------------- products
@products.get("")
def search(q: Optional[str] = None, categoryId: Optional[int] = None, expiration: Optional[str] = None,
           boycottStatus: Optional[str] = None, sort: str = "expirationDate", direction: str = "asc", page: int = 0,
           size: int = 20, stock: Optional[str] = None, discount: Optional[str] = None, expiresWithin: Optional[int] = None,
           _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return svc.search(db, q, categoryId, expiration, boycottStatus, sort, direction, page, min(max(size, 1), 200),
                      stock=stock, discount=discount, expires_within=expiresWithin)


@products.get("/{product_id}")
def get(product_id: int, _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return svc.get_product(db, product_id)


@products.post("", status_code=201)
def create(r: ProductRequest, user: AuthUser = Depends(P("products.write")), db: Db = Depends(get_db)):
    return svc.create_product(db, r, user)


@products.put("/{product_id}")
def update(product_id: int, r: ProductRequest, user: AuthUser = Depends(P("products.write")), db: Db = Depends(get_db)):
    return svc.update_product(db, product_id, r, user)


@products.delete("/{product_id}", status_code=204)
def delete(product_id: int, user: AuthUser = Depends(P("products.delete")), db: Db = Depends(get_db)):
    svc.delete_product(db, product_id, user)
    return Response(status_code=204)


@products.post("/{product_id}/image")
def image(product_id: int, file: UploadFile = File(...), user: AuthUser = Depends(P("products.write")),
                db: Db = Depends(get_db)):
    svc.get_row(db, product_id)
    content = file.file.read(images.MAX_BYTES + 1)
    url = images.store(content)
    audit(db, user, "PRODUCT_IMAGE", "PRODUCT", product_id, {"url": url})
    return svc.set_image(db, product_id, url)


@products.get("/{product_id}/price-history")
def history(product_id: int, _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return svc.price_history(db, product_id)


@products.get("/{product_id}/competitors")
def compare(product_id: int, _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return competitors.compare(db, svc.get_row(db, product_id))


@files.get("/api/files/products/{name}")
def product_file(name: str):
    path, media = images.load(name)
    return FileResponse(path, media_type=media, headers={"Cache-Control": "public, max-age=86400",
                                                         "X-Content-Type-Options": "nosniff"})


# ---------------------------------------------------------------- inventory
@inventory.post("/{product_id}/incoming")
def incoming(product_id: int, r: IncomingRequest, user: AuthUser = Depends(P("inventory.write")), db: Db = Depends(get_db)):
    return svc.receive(db, product_id, r.quantity, r.unitCost, r.reference, r.expirationDate, user, r.batchCode or None)


@inventory.post("/{product_id}/adjust")
def adjust(product_id: int, r: AdjustRequest, user: AuthUser = Depends(P("inventory.write")), db: Db = Depends(get_db)):
    return svc.adjust(db, product_id, r.newQuantity, r.note, user)


@inventory.post("/{product_id}/write-off-expired")
def write_off(product_id: int, user: AuthUser = Depends(P("inventory.write")), db: Db = Depends(get_db)):
    return svc.write_off_expired(db, product_id, user)


@inventory.get("/transactions")
def all_transactions(page: int = 0, size: int = 25, _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return svc.transactions(db, None, page, size)


@inventory.get("/{product_id}/transactions")
def product_transactions(product_id: int, page: int = 0, size: int = 25, _: AuthUser = Depends(P("catalog.read")),
                         db: Db = Depends(get_db)):
    return svc.transactions(db, product_id, page, size)


# ---------------------------------------------------------------- sales
@sales.post("", status_code=201)
def record(r: SaleRequest, user: AuthUser = Depends(P("sales.write")), db: Db = Depends(get_db)):
    return svc.record_sale(db, r, user)


@sales.get("")
def list_sales(from_: Optional[dt.date] = Query(None, alias="from"), to: Optional[dt.date] = None, page: int = 0, size: int = 20,
               _: AuthUser = Depends(P("reports.read")), db: Db = Depends(get_db)):
    return svc.list_sales(db, from_, to, page, size)


@sales.get("/history/{product_id}")
def sales_history(product_id: int, days: int = 90, _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return svc.sales_history(db, product_id, max(1, min(days, 730)))


@sales.get("/{sale_id}")
def get_sale(sale_id: int, _: AuthUser = Depends(P("reports.read")), db: Db = Depends(get_db)):
    return svc.get_sale(db, sale_id)
