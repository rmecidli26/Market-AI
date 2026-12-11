"""Catalogue, products, inventory and sales."""
from __future__ import annotations

import datetime as dt
import uuid
from decimal import ROUND_HALF_UP, Decimal

from . import boycott
from .core import Settings, audit, notify
from .db import Db
from .errors import ApiError
from .normalize import clean_display_name, normalize
from .pricing import manual_discount_block
from .schemas import ProductRequest, SaleRequest
from .security import AuthUser

TWO = Decimal("0.01")


def today() -> dt.date:
    return dt.date.today()


def expiration_status(exp: dt.date | None, ref: dt.date, critical: int, soon: int) -> str:
    if exp is None:
        return "NO_EXPIRY"
    days = (exp - ref).days
    if days < 0:
        return "EXPIRED"
    if days <= critical:
        return "CRITICAL"
    if days <= soon:
        return "EXPIRING_SOON"
    return "SAFE"


def discount_pct(original: Decimal, current: Decimal) -> Decimal:
    if original <= 0 or current >= original:
        return Decimal("0")
    return ((1 - current / original) * 100).quantize(Decimal("0.01"), ROUND_HALF_UP)


# ================================================================== catalogue
def find_category(db: Db, name: str | None) -> dict | None:
    if not name or not str(name).strip():
        return None
    n = normalize(name)
    for c in db.all("SELECT * FROM categories"):
        if normalize(c["name"]) == n or normalize(c["name_az"]) == n:
            return c
    return None


def find_or_create_brand(db: Db, name: str | None, parent: str | None = None) -> int | None:
    clean = clean_display_name(name)
    norm = normalize(clean)
    if not norm:
        return None
    bid = db.val("""INSERT INTO brands (name, normalized_name, parent_company) VALUES (%(n)s, %(nn)s, %(p)s)
                    ON CONFLICT (normalized_name) DO UPDATE
                      SET parent_company = COALESCE(EXCLUDED.parent_company, brands.parent_company)
                    RETURNING id""", {"n": clean, "nn": norm, "p": clean_display_name(parent) or None})
    return bid


def find_or_create_supplier(db: Db, name: str | None) -> int | None:
    clean = clean_display_name(name)
    if not clean:
        return None
    sid = db.val("SELECT id FROM suppliers WHERE lower(name) = lower(%(n)s)", {"n": clean})
    return sid or db.val("INSERT INTO suppliers (name) VALUES (%(n)s) RETURNING id", {"n": clean})


def categories(db: Db) -> list[dict]:
    return db.all("""SELECT id, name, name_az AS "nameAz", perishable, default_elasticity::float AS "defaultElasticity"
                     FROM categories ORDER BY name""")


# ================================================================== product DTO
PRODUCT_SELECT = """
SELECT p.*, b.name AS brand_name, b.parent_company, c.name AS category_name, c.name_az AS category_name_az,
       c.parent_id AS category_parent_id, pc.name AS parent_category_name, pc.name_az AS parent_category_name_az,
       s.name AS supplier_name, i.quantity AS stock, i.reorder_level,
       bb.brand_name AS bb_name, bb.category AS bb_category, bb.reason AS bb_reason,
       src.title AS bb_source_title, src.url AS bb_source_url
FROM products p
JOIN categories c ON c.id = p.category_id
LEFT JOIN categories pc ON pc.id = c.parent_id
LEFT JOIN brands b ON b.id = p.brand_id
LEFT JOIN suppliers s ON s.id = p.supplier_id
LEFT JOIN inventory i ON i.product_id = p.id
LEFT JOIN boycott_brands bb ON bb.id = p.boycott_brand_id
LEFT JOIN boycott_sources src ON src.id = bb.primary_source_id
"""


class Thresholds:
    def __init__(self, db: Db):
        s = Settings(db)
        self.critical = s.int("expiry.critical_days")
        self.soon = s.int("expiry.soon_days")
        self.block_under_review = s.bool("boycott.block_under_review")


def to_dto(r: dict, t: Thresholds, ref: dt.date | None = None) -> dict:
    ref = ref or today()
    stock = r["stock"] or 0
    exp = r["expiration_date"]
    expired = exp is not None and exp < ref
    block = manual_discount_block(ref, exp, r["boycott_status"], t.block_under_review)
    clear = r["boycott_status"] == "CLEAR"
    return {
        "id": r["id"], "name": r["name"], "brandId": r["brand_id"], "brand": r["brand_name"],
        "parentCompany": r["parent_company"], "categoryId": r["category_id"], "categoryName": r["category_name"],
        "categoryNameAz": r["category_name_az"], "supplierId": r["supplier_id"], "supplierName": r["supplier_name"],
        "barcode": r["barcode"], "description": r["description"], "packageSize": r["package_size"], "unit": r["unit"],
        "costPrice": r["cost_price"], "originalPrice": r["original_price"], "currentPrice": r["current_price"],
        "minPrice": r["min_price"], "discountPct": discount_pct(r["original_price"], r["current_price"]),
        "expirationDate": exp, "daysToExpiry": None if exp is None else (exp - ref).days,
        "expirationStatus": expiration_status(exp, ref, t.critical, t.soon), "imageUrl": r["image_url"],
        "stock": stock, "reorderLevel": r["reorder_level"] or 0, "lowStock": stock <= (r["reorder_level"] or 0),
        "boycott": {
            "status": r["boycott_status"], "boycottBrandId": r["boycott_brand_id"], "boycottBrand": r["bb_name"],
            "category": r["bb_category"], "matchType": r["boycott_match_type"],
            "reason": None if clear else (r["boycott_match_reason"] or r["bb_reason"]),
            "sourceTitle": r["bb_source_title"], "sourceUrl": r["bb_source_url"], "override": r["boycott_override"]},
        "pricingRestricted": block is not None, "pricingBlockReason": block,
        "availableForSale": r["active"] and not expired and stock > 0, "active": r["active"],
        "synthetic": r["is_synthetic"], "createdAt": r["created_at"], "updatedAt": r["updated_at"],
        "discountedPrice": r["current_price"], "priceSource": r["price_source"], "discountGroupId": r["discount_group_id"],
        "parentCategoryId": r.get("category_parent_id"), "parentCategoryName": r.get("parent_category_name"),
        "parentCategoryNameAz": r.get("parent_category_name_az"),
        "discountStatus": "ON_SALE" if r["current_price"] < r["original_price"] else "FULL_PRICE",
        "code": f"MAI-{r['id']:05d}",
    }


def get_row(db: Db, product_id: int) -> dict:
    r = db.one(PRODUCT_SELECT + " WHERE p.id = %(id)s", {"id": product_id})
    if r is None:
        raise ApiError.not_found("Product")
    return r


def get_product(db: Db, product_id: int) -> dict:
    return to_dto(get_row(db, product_id), Thresholds(db))


SORTS = {"name": "p.name", "expirationDate": "p.expiration_date", "currentPrice": "p.current_price",
         "originalPrice": "p.original_price", "createdAt": "p.created_at", "barcode": "p.barcode",
         "discount": "(p.current_price / p.original_price)",
         "createdAt": "p.created_at", "inventory.quantity": "i.quantity"}


def search(db: Db, q: str | None, category_id: int | None, expiration: str | None, boycott_status: str | None,
           sort: str, direction: str, page: int, size: int, stock: str | None = None, discount: str | None = None,
           expires_within: int | None = None, ids_only: bool = False) -> dict:
    t = Thresholds(db)
    ref = today()
    where = ["p.active"]
    p: dict = {"ref": ref, "crit": ref + dt.timedelta(days=t.critical), "crit1": ref + dt.timedelta(days=t.critical + 1),
               "soon": ref + dt.timedelta(days=t.soon)}
    if q and q.strip():
        where.append("(p.normalized_name LIKE %(qn)s OR b.normalized_name LIKE %(qn)s OR p.barcode LIKE %(qr)s)")
        p["qn"] = f"%{normalize(q)}%"
        p["qr"] = f"%{q.strip()}%"
    if category_id:  # a category also covers its subcategories
        where.append("(p.category_id = %(cat)s OR p.category_id IN (SELECT id FROM categories WHERE parent_id = %(cat)s))")
        p["cat"] = category_id
    if stock == "OUT":
        where.append("COALESCE(i.quantity, 0) = 0")
    elif stock == "LOW":
        where.append("COALESCE(i.quantity, 0) > 0 AND i.quantity <= i.reorder_level")
    elif stock == "IN":
        where.append("COALESCE(i.quantity, 0) > COALESCE(i.reorder_level, 0)")
    if discount == "ON":
        where.append("p.current_price < p.original_price")
    elif discount == "OFF":
        where.append("p.current_price >= p.original_price")
    if expires_within is not None:
        where.append("p.expiration_date <= %(ew)s")
        p["ew"] = ref + dt.timedelta(days=expires_within)
    if boycott_status in ("CLEAR", "FLAGGED", "UNDER_REVIEW", "RESTRICTED"):
        where.append("p.boycott_status = %(bs)s")
        p["bs"] = boycott_status
    elif boycott_status == "BOYCOTT":        # every product linked to a boycott list (shown red)
        where.append("p.boycott_status IN ('RESTRICTED', 'FLAGGED')")
    elif boycott_status == "NOT_BOYCOTT":    # normal products (shown green)
        where.append("p.boycott_status = 'CLEAR'")
    where.append({
        "NO_EXPIRY": "p.expiration_date IS NULL", "EXPIRED": "p.expiration_date < %(ref)s",
        "CRITICAL": "p.expiration_date BETWEEN %(ref)s AND %(crit)s",
        "EXPIRING_SOON": "p.expiration_date BETWEEN %(crit1)s AND %(soon)s", "SAFE": "p.expiration_date > %(soon)s",
    }.get(expiration or "", "TRUE"))
    order = SORTS.get(sort, "p.name") + (" DESC" if (direction or "").lower() == "desc" else " ASC") + " NULLS LAST, p.id"
    size = max(1, min(size, 200 if not ids_only else 10000))
    page = max(0, page)
    sql_where = " WHERE " + " AND ".join(where)
    if ids_only:  # bulk actions / filtered export on the whole result, not only the visible page
        return {"ids": [r["id"] for r in db.all("SELECT p.id FROM products p LEFT JOIN brands b ON b.id = p.brand_id "
                                                 "LEFT JOIN inventory i ON i.product_id = p.id" + sql_where
                                                 + f" ORDER BY {order} LIMIT 10000", p)]}
    total = db.val("SELECT count(*) FROM products p LEFT JOIN brands b ON b.id = p.brand_id "
                   "LEFT JOIN inventory i ON i.product_id = p.id" + sql_where, p)
    rows = db.all(PRODUCT_SELECT + sql_where + f" ORDER BY {order} LIMIT %(lim)s OFFSET %(off)s",
                  {**p, "lim": size, "off": page * size})
    return page_of([to_dto(r, t, ref) for r in rows], page, size, total)


def page_of(content: list, page: int, size: int, total: int) -> dict:
    return {"content": content, "page": page, "size": size, "totalElements": total,
            "totalPages": (total + size - 1) // size if size else 0}


def _blank(s: str | None) -> str | None:
    return s.strip() if s and s.strip() else None


def _fields(db: Db, r: ProductRequest) -> dict:
    if db.val("SELECT id FROM categories WHERE id = %(id)s", {"id": r.categoryId}) is None:
        raise ApiError.bad("INVALID_CATEGORY", "Unknown category")
    name = clean_display_name(r.name)
    return {"name": name, "nn": normalize(name), "brand": find_or_create_brand(db, r.brand, r.parentCompany),
            "cat": r.categoryId, "sup": find_or_create_supplier(db, r.supplierName), "bc": _blank(r.barcode),
            "desc": r.description, "size": r.packageSize, "unit": r.unit or "PCS", "cost": r.costPrice,
            "orig": r.originalPrice, "cur": r.currentPrice or r.originalPrice, "min": r.minPrice,
            "exp": r.expirationDate, "img": _blank(r.imageUrl)}


def _enforce_manual_price(db: Db, product_id: int, requested: Decimal | None = None) -> None:
    """Discounts (current < original) are refused for expired and boycott-restricted products."""
    r = db.one("SELECT original_price, current_price, expiration_date, boycott_status FROM products WHERE id = %(id)s",
               {"id": product_id})
    price = requested if requested is not None else r["current_price"]
    if price < r["original_price"]:
        block = manual_discount_block(today(), r["expiration_date"], r["boycott_status"],
                                      Settings(db).bool("boycott.block_under_review"))
        if block:
            raise ApiError.conflict("PRICING_RESTRICTED", f"Discounts are not allowed for this product: {block}")


def create_product(db: Db, r: ProductRequest, actor: AuthUser | None, ref_type: str = "INCOMING",
                   forced_id: int | None = None) -> dict:
    if r.expirationDate and r.expirationDate < today():
        raise ApiError.bad("ALREADY_EXPIRED", "Expiration date is in the past")
    f = _fields(db, r)
    if f["bc"] and db.val("SELECT id FROM products WHERE barcode = %(b)s", {"b": f["bc"]}):
        raise ApiError.conflict("DUPLICATE_BARCODE", "A product with this barcode already exists")
    pid = db.val("""INSERT INTO products (id, name, normalized_name, brand_id, category_id, supplier_id, barcode, description,
                      package_size, unit, cost_price, original_price, current_price, min_price, expiration_date, image_url, created_by)
                    VALUES (COALESCE(%(fid)s, nextval(pg_get_serial_sequence('products', 'id'))), %(name)s, %(nn)s, %(brand)s,
                      %(cat)s, %(sup)s, %(bc)s, %(desc)s, %(size)s, %(unit)s, %(cost)s,
                      %(orig)s, %(cur)s, %(min)s, %(exp)s, %(img)s, %(uid)s) RETURNING id""",
                 {**f, "uid": actor.id if actor else None, "fid": forced_id})
    if forced_id is not None:  # keep the sequence ahead of explicitly imported IDs
        db.val("SELECT setval(pg_get_serial_sequence('products', 'id'), GREATEST((SELECT max(id) FROM products), 1))")
    db.exec("INSERT INTO inventory (product_id, quantity, reorder_level) VALUES (%(p)s, 0, %(r)s)",
            {"p": pid, "r": 10 if r.reorderLevel is None else r.reorderLevel})
    if r.initialStock:
        change_stock(db, pid, ref_type, r.initialStock, r.costPrice, "PRODUCT-CREATE", "Initial stock", actor,
                     expiration=r.expirationDate)
    boycott.evaluate_product(db, pid)
    _enforce_manual_price(db, pid, f["cur"])
    _after_stock_change(db, pid)
    audit(db, actor, "PRODUCT_CREATED", "PRODUCT", pid, {"name": f["name"]})
    return get_product(db, pid)


def update_product(db: Db, product_id: int, r: ProductRequest, actor: AuthUser | None) -> dict:
    old = db.one("SELECT current_price, expiration_date FROM products WHERE id = %(id)s", {"id": product_id})
    if old is None:
        raise ApiError.not_found("Product")
    if r.expirationDate and r.expirationDate < today() and r.expirationDate != old["expiration_date"]:
        raise ApiError.bad("ALREADY_EXPIRED", "Expiration date is in the past")
    f = _fields(db, r)
    open_batches = db.all("""SELECT id, expiration_date FROM inventory_batches WHERE product_id = %(p)s
                             AND quantity_remaining > 0""", {"p": product_id})
    if r.expirationDate and r.expirationDate != old["expiration_date"] and open_batches:
        if len(open_batches) > 1:
            raise ApiError.bad("BATCH_MANAGED_EXPIRY", "This product has several batches: change the expiry on the batch")
        db.exec("UPDATE inventory_batches SET expiration_date = %(e)s WHERE id = %(id)s",
                {"e": r.expirationDate, "id": open_batches[0]["id"]})
    if f["bc"] and db.val("SELECT id FROM products WHERE barcode = %(b)s AND id <> %(id)s", {"b": f["bc"], "id": product_id}):
        raise ApiError.conflict("DUPLICATE_BARCODE", "A product with this barcode already exists")
    db.exec("""UPDATE products SET name=%(name)s, normalized_name=%(nn)s, brand_id=%(brand)s, category_id=%(cat)s,
               supplier_id=%(sup)s, barcode=%(bc)s, description=%(desc)s, package_size=%(size)s, unit=%(unit)s,
               cost_price=%(cost)s, original_price=%(orig)s, current_price=%(cur)s, min_price=%(min)s,
               expiration_date=%(exp)s, image_url=COALESCE(%(img)s, image_url), updated_at=now() WHERE id=%(id)s""",
            {**f, "id": product_id})
    boycott.evaluate_product(db, product_id)
    _enforce_manual_price(db, product_id, f["cur"])
    if r.reorderLevel is not None:
        db.exec("UPDATE inventory SET reorder_level = %(r)s WHERE product_id = %(p)s", {"r": r.reorderLevel, "p": product_id})
    if old["current_price"] != f["cur"]:
        db.exec("""INSERT INTO price_history (product_id, old_price, new_price, discount_pct, reason, changed_by)
                   VALUES (%(p)s, %(o)s, %(n)s, %(d)s, 'MANUAL', %(u)s)""",
                {"p": product_id, "o": old["current_price"], "n": f["cur"], "d": discount_pct(f["orig"], f["cur"]),
                 "u": actor.id if actor else None})
    audit(db, actor, "PRODUCT_UPDATED", "PRODUCT", product_id, {"oldPrice": old["current_price"], "newPrice": f["cur"]})
    sync_expiry(db, product_id)
    _after_stock_change(db, product_id)
    return get_product(db, product_id)


BULK_FIELDS = {"categoryId", "reorderLevel", "discountGroupId", "active"}


def bulk_update(db: Db, ids: list[int], changes: dict, actor: AuthUser) -> int:
    """Bulk edit of the fields that are safe to set for many products at once."""
    bad = set(changes) - BULK_FIELDS
    if bad or not changes:
        raise ApiError.bad("BULK_FIELDS", "Only categoryId, reorderLevel, discountGroupId and active can be bulk-updated")
    ids = [int(x) for x in ids][:5000]
    if not ids:
        return 0
    if "categoryId" in changes and not db.val("SELECT 1 FROM categories WHERE id = %(c)s", {"c": changes["categoryId"]}):
        raise ApiError.bad("INVALID_CATEGORY", "Unknown category")
    if changes.get("discountGroupId") and not db.val("SELECT 1 FROM discount_groups WHERE id = %(g)s",
                                                     {"g": changes["discountGroupId"]}):
        raise ApiError.bad("INVALID_GROUP", "Unknown discount group")
    n = 0
    if "categoryId" in changes:
        n = db.exec("UPDATE products SET category_id = %(v)s, updated_at = now() WHERE id = ANY(%(ids)s)",
                    {"v": changes["categoryId"], "ids": ids})
    if "discountGroupId" in changes:
        n = db.exec("UPDATE products SET discount_group_id = %(v)s, updated_at = now() WHERE id = ANY(%(ids)s)",
                    {"v": changes["discountGroupId"] or None, "ids": ids})
    if "active" in changes:
        n = db.exec("UPDATE products SET active = %(v)s, updated_at = now() WHERE id = ANY(%(ids)s)",
                    {"v": bool(changes["active"]), "ids": ids})
    if "reorderLevel" in changes:
        if int(changes["reorderLevel"]) < 0:
            raise ApiError.bad("VALIDATION_ERROR", "Minimum stock cannot be negative")
        n = db.exec("UPDATE inventory SET reorder_level = %(v)s WHERE product_id = ANY(%(ids)s)",
                    {"v": int(changes["reorderLevel"]), "ids": ids})
    audit(db, actor, "PRODUCTS_BULK_UPDATED", "PRODUCT", None, {"ids": ids[:100], "count": len(ids), "changes": changes})
    from . import discounts
    discounts.run(db, "PRODUCT_CHANGE", actor)
    return n


def delete_product(db: Db, product_id: int, actor: AuthUser) -> None:
    """Soft delete keeps sales history intact; the barcode is freed for re-use."""
    name = db.val("UPDATE products SET active = FALSE, barcode = NULL, updated_at = now() WHERE id = %(id)s RETURNING name",
                  {"id": product_id})
    if name is None:
        raise ApiError.not_found("Product")
    audit(db, actor, "PRODUCT_DELETED", "PRODUCT", product_id, {"name": name})


def set_image(db: Db, product_id: int, url: str) -> dict:
    if db.exec("UPDATE products SET image_url = %(u)s WHERE id = %(id)s", {"u": url, "id": product_id}) == 0:
        raise ApiError.not_found("Product")
    return get_product(db, product_id)


def price_history(db: Db, product_id: int) -> list[dict]:
    return db.all("""SELECT id, old_price AS "oldPrice", new_price AS "newPrice", discount_pct AS "discountPct", reason,
                            recommendation_id AS "recommendationId", changed_at AS "changedAt"
                     FROM price_history WHERE product_id = %(p)s ORDER BY changed_at DESC""", {"p": product_id})


# ================================================================== inventory
TX_SELECT = """SELECT id, product_id AS "productId", type, quantity_change AS "quantityChange",
                      quantity_before AS "quantityBefore", quantity_after AS "quantityAfter", unit_cost AS "unitCost",
                      reference, note, user_id AS "userId", created_at AS "createdAt" FROM inventory_transactions"""


# ================================================================== batch-aware stock
BATCH_SELECT = """SELECT id, product_id AS "productId", batch_code AS "batchCode", quantity_initial AS "quantityInitial",
                         quantity_remaining AS "quantityRemaining", expiration_date AS "expirationDate",
                         purchase_date AS "purchaseDate", unit_cost AS "unitCost", supplier_id AS "supplierId",
                         reference, created_at AS "createdAt",
                         CASE WHEN expiration_date < CURRENT_DATE THEN 'EXPIRED'
                              WHEN quantity_remaining = 0 THEN 'EMPTY' ELSE 'SELLABLE' END AS status
                  FROM inventory_batches"""


def sync_expiry(db: Db, product_id: int) -> None:
    """products.expiration_date = nearest batch that can still be sold; if only expired stock is left, the
    nearest expired batch (so the product shows as EXPIRED). A product with any valid batch is never 'expired'."""
    db.exec("""UPDATE products p SET expiration_date = COALESCE(
                 (SELECT min(expiration_date) FROM inventory_batches WHERE product_id = p.id AND quantity_remaining > 0
                    AND expiration_date >= CURRENT_DATE),
                 (SELECT min(expiration_date) FROM inventory_batches WHERE product_id = p.id AND quantity_remaining > 0),
                 p.expiration_date)
               WHERE p.id = %(p)s""", {"p": product_id})


def sellable_quantity(db: Db, product_id: int) -> int:
    return db.val("""SELECT COALESCE(sum(quantity_remaining), 0)::int FROM inventory_batches WHERE product_id = %(p)s
                     AND quantity_remaining > 0 AND (expiration_date IS NULL OR expiration_date >= CURRENT_DATE)""",
                  {"p": product_id})


def _consume(db: Db, product_id: int, qty: int, which: str) -> list[tuple[int, int]]:
    """Takes qty units from batches, first-expiring-first-out. which: SELLABLE | EXPIRED | ANY."""
    cond = {"SELLABLE": "AND (expiration_date IS NULL OR expiration_date >= CURRENT_DATE)",
            "EXPIRED": "AND expiration_date < CURRENT_DATE", "ANY": ""}[which]
    taken, left = [], qty
    for b in db.all(f"""SELECT id, quantity_remaining FROM inventory_batches WHERE product_id = %(p)s
                        AND quantity_remaining > 0 {cond} ORDER BY expiration_date NULLS LAST, id FOR UPDATE""",
                    {"p": product_id}):
        if left <= 0:
            break
        n = min(left, b["quantity_remaining"])
        db.exec("UPDATE inventory_batches SET quantity_remaining = quantity_remaining - %(n)s WHERE id = %(id)s",
                {"n": n, "id": b["id"]})
        taken.append((b["id"], n))
        left -= n
    if left > 0:
        raise ApiError.conflict("INSUFFICIENT_STOCK", f"Not enough {'sellable ' if which == 'SELLABLE' else ''}stock")
    return taken


def change_stock(db: Db, product_id: int, type_: str, delta: int, unit_cost, reference: str | None, note: str | None,
                 actor: AuthUser | None, expiration: dt.date | None = None, batch_code: str | None = None,
                 consume: str | None = None) -> dict:
    """Row-locked stock change kept in step with inventory batches; stock can never become negative.
    delta > 0 creates a batch (with its own expiry); delta < 0 takes from batches first-expiring-first-out
    (sales only from batches that are not expired)."""
    before = db.val("SELECT quantity FROM inventory WHERE product_id = %(p)s FOR UPDATE", {"p": product_id})
    if before is None:
        raise ApiError.not_found("Inventory")
    after = before + delta
    if after < 0:
        raise ApiError.conflict("INSUFFICIENT_STOCK", f"Not enough stock (available {before})")
    batch_id = None
    if delta > 0:
        p = db.one("SELECT expiration_date, supplier_id FROM products WHERE id = %(p)s", {"p": product_id})
        exp = expiration if expiration is not None else p["expiration_date"]
        code = batch_code or f"B{dt.datetime.now():%y%m%d%H%M%S}-{uuid.uuid4().hex[:4]}"
        batch_id = db.val("""INSERT INTO inventory_batches (product_id, batch_code, quantity_initial, quantity_remaining,
                               expiration_date, unit_cost, supplier_id, reference)
                             VALUES (%(p)s, %(c)s, %(q)s, %(q)s, %(e)s, %(u)s, %(s)s, %(r)s) RETURNING id""",
                          {"p": product_id, "c": code, "q": delta, "e": exp, "u": unit_cost, "s": p["supplier_id"],
                           "r": reference})
    elif delta < 0:
        taken = _consume(db, product_id, -delta, consume or ("SELLABLE" if type_ == "SALE" else "ANY"))
        batch_id = taken[0][0] if len(taken) == 1 else None
    db.exec("UPDATE inventory SET quantity = %(q)s, updated_at = now() WHERE product_id = %(p)s", {"q": after, "p": product_id})
    sync_expiry(db, product_id)
    return db.one("""INSERT INTO inventory_transactions (product_id, type, quantity_change, quantity_before, quantity_after,
                       unit_cost, reference, note, user_id, batch_id)
                     VALUES (%(p)s, %(t)s, %(d)s, %(b)s, %(a)s, %(c)s, %(r)s, %(n)s, %(u)s, %(bid)s)
                     RETURNING id, product_id AS "productId", type, quantity_change AS "quantityChange",
                       quantity_before AS "quantityBefore", quantity_after AS "quantityAfter", unit_cost AS "unitCost",
                       reference, note, user_id AS "userId", batch_id AS "batchId", created_at AS "createdAt" """,
                  {"p": product_id, "t": type_, "d": delta, "b": before, "a": after, "c": unit_cost, "r": reference,
                   "n": note, "u": actor.id if actor else None, "bid": batch_id})


def batches(db: Db, product_id: int | None = None, status: str | None = None, days: int | None = None) -> list[dict]:
    where, params = ["1=1"], {}
    if product_id:
        where.append("product_id = %(p)s")
        params["p"] = product_id
    if status == "SELLABLE":
        where.append("quantity_remaining > 0 AND (expiration_date IS NULL OR expiration_date >= CURRENT_DATE)")
    elif status == "EXPIRED":
        where.append("quantity_remaining > 0 AND expiration_date < CURRENT_DATE")
    elif status == "OPEN":
        where.append("quantity_remaining > 0")
    if days is not None:
        where.append("expiration_date <= CURRENT_DATE + %(d)s")
        params["d"] = days
    inner = BATCH_SELECT + " WHERE " + " AND ".join(where) + " ORDER BY expiration_date NULLS LAST, id LIMIT 2000"
    # product fields for lists (name colouring, price shown next to each batch)
    return db.all(f"""SELECT b.*, p.name AS "productName", p.barcode, p.boycott_status AS "boycottStatus",
                             p.current_price AS "currentPrice", p.original_price AS "originalPrice", p.image_url AS "imageUrl",
                             c.name AS "categoryName", c.name_az AS "categoryNameAz",
                             (b."expirationDate" - CURRENT_DATE) AS "daysLeft"
                      FROM ({inner}) b JOIN products p ON p.id = b."productId" JOIN categories c ON c.id = p.category_id
                      ORDER BY b."expirationDate" NULLS LAST, b.id""", params)


def receive(db: Db, product_id: int, qty: int, unit_cost, reference: str | None, new_exp: dt.date | None,
            actor: AuthUser, batch_code: str | None = None) -> dict:
    p = db.one("SELECT cost_price, expiration_date FROM products WHERE id = %(id)s", {"id": product_id})
    if p is None:
        raise ApiError.not_found("Product")
    if new_exp is not None and new_exp < today():
        raise ApiError.bad("ALREADY_EXPIRED", "Incoming stock cannot already be expired")
    if new_exp is None and p["expiration_date"] is not None and p["expiration_date"] < today():
        raise ApiError.bad("EXPIRATION_REQUIRED", "This product is expired: provide the expiration date of the incoming batch")
    if batch_code and db.val("SELECT 1 FROM inventory_batches WHERE product_id = %(p)s AND batch_code = %(c)s",
                             {"p": product_id, "c": batch_code}):
        raise ApiError.conflict("DUPLICATE_BATCH", "This batch code already exists for the product")
    t = change_stock(db, product_id, "INCOMING", qty, unit_cost if unit_cost is not None else p["cost_price"],
                     reference, "Goods received", actor, expiration=new_exp, batch_code=batch_code)
    audit(db, actor, "STOCK_RECEIVED", "PRODUCT", product_id, {"quantity": qty, "batch": t["batchId"]})
    _after_stock_change(db, product_id)
    return t


def adjust(db: Db, product_id: int, new_qty: int, note: str | None, actor: AuthUser) -> dict:
    current = db.val("SELECT quantity FROM inventory WHERE product_id = %(p)s FOR UPDATE", {"p": product_id})
    if current is None:
        raise ApiError.not_found("Inventory")
    t = change_stock(db, product_id, "ADJUSTMENT", new_qty - current, None, None, note or "Stock count adjustment", actor)
    audit(db, actor, "STOCK_ADJUSTED", "PRODUCT", product_id, {"delta": new_qty - current, "note": note})
    _after_stock_change(db, product_id)
    return t


def write_off_expired(db: Db, product_id: int, actor: AuthUser) -> dict:
    """Removes only the EXPIRED batches; valid batches of the same product stay on sale."""
    p = db.one("SELECT cost_price FROM products WHERE id = %(id)s", {"id": product_id})
    if p is None:
        raise ApiError.not_found("Product")
    expired = db.all("""SELECT id, quantity_remaining FROM inventory_batches WHERE product_id = %(p)s
                        AND quantity_remaining > 0 AND expiration_date < CURRENT_DATE""", {"p": product_id})
    qty = sum(b["quantity_remaining"] for b in expired)
    if not expired:
        raise ApiError.conflict("NOT_EXPIRED", "This product has no expired batches")
    t = change_stock(db, product_id, "EXPIRED_WRITEOFF", -qty, p["cost_price"], None,
                     "Expired stock removed from sale", actor, consume="EXPIRED")
    for b in expired:
        db.exec("""INSERT INTO product_status_history (product_id, batch_id, status, note) VALUES (%(p)s, %(b)s, 'WRITTEN_OFF', %(n)s)
                   ON CONFLICT (batch_id, status) DO NOTHING""",
                {"p": product_id, "b": b["id"], "n": f"{b['quantity_remaining']} units written off"})
    audit(db, actor, "EXPIRED_WRITEOFF", "PRODUCT", product_id, {"quantity": qty})
    _after_stock_change(db, product_id)
    return t


def _after_stock_change(db: Db, product_id: int) -> None:
    from . import discounts  # local import: discounts imports this module
    discounts.recalculate_for_product(db, product_id, "PRODUCT_CHANGE")


def transactions(db: Db, product_id: int | None, page: int, size: int) -> dict:
    size, page = max(1, min(size, 200)), max(0, page)
    where = " WHERE product_id = %(p)s" if product_id else ""
    total = db.val("SELECT count(*) FROM inventory_transactions" + where, {"p": product_id})
    rows = db.all(TX_SELECT + where + " ORDER BY created_at DESC, id DESC LIMIT %(l)s OFFSET %(o)s",
                  {"p": product_id, "l": size, "o": page * size})
    return page_of(rows, page, size, total)


# ================================================================== sales
def record_sale(db: Db, req: SaleRequest, actor: AuthUser | None) -> dict:
    ref = today()
    qty: dict[int, int] = {}
    for it in req.items:
        qty[it.productId] = qty.get(it.productId, 0) + it.quantity
    number = f"S-{dt.datetime.now():%Y%m%d%H%M%S}-{uuid.uuid4().hex[:6]}"
    sale_id = db.val("INSERT INTO sales (sale_number, total_amount, user_id) VALUES (%(n)s, 0, %(u)s) RETURNING id",
                     {"n": number, "u": actor.id if actor else None})
    total = Decimal("0")
    for pid in sorted(qty):  # stable lock order avoids deadlocks
        p = db.one("SELECT name, active, expiration_date, current_price, original_price, cost_price FROM products WHERE id = %(id)s",
                   {"id": pid})
        if p is None:
            raise ApiError.not_found(f"Product {pid}")
        if not p["active"]:
            raise ApiError.conflict("PRODUCT_INACTIVE", f"{p['name']} is not available")
        sellable = sellable_quantity(db, pid)
        if sellable == 0 and db.val("SELECT 1 FROM inventory_batches WHERE product_id = %(p)s AND quantity_remaining > 0",
                                    {"p": pid}):
            raise ApiError.conflict("PRODUCT_EXPIRED", f"{p['name']} is expired and cannot be sold")
        if p["expiration_date"] is not None and p["expiration_date"] < ref and sellable == 0:
            raise ApiError.conflict("PRODUCT_EXPIRED", f"{p['name']} is expired and cannot be sold")
        if qty[pid] > sellable:
            raise ApiError.conflict("INSUFFICIENT_STOCK", f"Only {sellable} sellable (not expired) units of {p['name']}")
        t = change_stock(db, pid, "SALE", -qty[pid], p["cost_price"], number, None, actor)
        line = (p["current_price"] * qty[pid]).quantize(TWO, ROUND_HALF_UP)
        disc = discount_pct(p["original_price"], p["current_price"])
        db.exec("""INSERT INTO sale_items (sale_id, product_id, quantity, unit_price, original_price, discount_pct, line_total,
                     stock_before, stock_after) VALUES (%(s)s, %(p)s, %(q)s, %(u)s, %(o)s, %(d)s, %(l)s, %(b)s, %(a)s)""",
                {"s": sale_id, "p": pid, "q": qty[pid], "u": p["current_price"], "o": p["original_price"], "d": disc,
                 "l": line, "b": t["quantityBefore"], "a": t["quantityAfter"]})
        # keep the ML training table in sync with point-of-sale transactions
        db.exec("""
            INSERT INTO historical_sales (product_id, sale_date, quantity_sold, avg_selling_price, original_price, discount_pct,
                revenue, stock_before, stock_after, days_to_expiry, is_synthetic)
            VALUES (%(p)s, %(d)s, %(q)s, %(u)s, %(o)s, %(disc)s, %(l)s, %(b)s, %(a)s, %(dte)s, false)
            ON CONFLICT (product_id, sale_date) DO UPDATE SET
                quantity_sold = historical_sales.quantity_sold + EXCLUDED.quantity_sold,
                revenue = historical_sales.revenue + EXCLUDED.revenue,
                avg_selling_price = round((historical_sales.revenue + EXCLUDED.revenue)
                    / NULLIF(historical_sales.quantity_sold + EXCLUDED.quantity_sold, 0), 2),
                discount_pct = GREATEST(0, round((1 - ((historical_sales.revenue + EXCLUDED.revenue)
                    / NULLIF(historical_sales.quantity_sold + EXCLUDED.quantity_sold, 0)) / EXCLUDED.original_price) * 100, 2)),
                stock_after = EXCLUDED.stock_after, days_to_expiry = EXCLUDED.days_to_expiry, is_synthetic = false""",
                {"p": pid, "d": ref, "q": qty[pid], "u": p["current_price"], "o": p["original_price"], "disc": disc,
                 "l": line, "b": t["quantityBefore"], "a": t["quantityAfter"],
                 "dte": None if p["expiration_date"] is None else (p["expiration_date"] - ref).days})
        total += line
    db.exec("UPDATE sales SET total_amount = %(t)s WHERE id = %(id)s", {"t": total, "id": sale_id})
    audit(db, actor, "SALE_RECORDED", "SALE", number, {"total": total, "lines": len(qty)})
    return get_sale(db, sale_id)


def _sale_dtos(db: Db, sales: list[dict]) -> list[dict]:
    if not sales:
        return []
    items = db.all("""SELECT si.sale_id, si.product_id AS "productId", p.name AS "productName", p.boycott_status AS "boycottStatus",
                             si.quantity, si.unit_price AS "unitPrice", si.original_price AS "originalPrice",
                             si.discount_pct AS "discountPct", si.line_total AS "lineTotal"
                      FROM sale_items si JOIN products p ON p.id = si.product_id WHERE si.sale_id = ANY(%(ids)s) ORDER BY si.id""",
                   {"ids": [s["id"] for s in sales]})
    by_sale: dict[int, list] = {}
    for it in items:
        by_sale.setdefault(it.pop("sale_id"), []).append(it)
    return [{"id": s["id"], "saleNumber": s["sale_number"], "soldAt": s["sold_at"], "totalAmount": s["total_amount"],
             "userId": s["user_id"], "items": by_sale.get(s["id"], [])} for s in sales]


def get_sale(db: Db, sale_id: int) -> dict:
    s = db.all("SELECT * FROM sales WHERE id = %(id)s", {"id": sale_id})
    if not s:
        raise ApiError.not_found("Sale")
    return _sale_dtos(db, s)[0]


def list_sales(db: Db, start: dt.date | None, end: dt.date | None, page: int, size: int) -> dict:
    size, page = max(1, min(size, 100)), max(0, page)
    p = {"f": start or today() - dt.timedelta(days=30), "t": (end or today()) + dt.timedelta(days=1),
         "l": size, "o": page * size}
    total = db.val("SELECT count(*) FROM sales WHERE sold_at >= %(f)s AND sold_at < %(t)s", p)
    rows = db.all("SELECT * FROM sales WHERE sold_at >= %(f)s AND sold_at < %(t)s ORDER BY sold_at DESC LIMIT %(l)s OFFSET %(o)s", p)
    return page_of(_sale_dtos(db, rows), page, size, total)


def sales_history(db: Db, product_id: int, days: int) -> list[dict]:
    return db.all("""SELECT sale_date AS date, quantity_sold AS quantity, avg_selling_price AS price,
                            discount_pct AS "discountPct", revenue, is_synthetic AS synthetic
                     FROM historical_sales WHERE product_id = %(p)s AND sale_date >= %(f)s ORDER BY sale_date""",
                  {"p": product_id, "f": today() - dt.timedelta(days=max(1, min(days, 730)))})


# ================================================================== alerts (daily job)
def scan_alerts(db: Db) -> None:
    t = Thresholds(db)
    ref = today()
    # batches that expired: status history (once per batch) - the product stays sellable if other batches are valid
    for b in db.all("""SELECT x.id, x.product_id, x.quantity_remaining, x.expiration_date, p.name FROM inventory_batches x
                       JOIN products p ON p.id = x.product_id WHERE p.active AND x.quantity_remaining > 0
                       AND x.expiration_date < %(r)s""", {"r": ref}):
        db.exec("""INSERT INTO product_status_history (product_id, batch_id, status, note) VALUES (%(p)s, %(b)s, 'EXPIRED', %(n)s)
                   ON CONFLICT (batch_id, status) DO NOTHING""",
                {"p": b["product_id"], "b": b["id"], "n": f"{b['quantity_remaining']} units expired on {b['expiration_date']}"})
    for p in db.all("""SELECT p.id, p.name, sum(x.quantity_remaining)::int AS quantity FROM inventory_batches x
                       JOIN products p ON p.id = x.product_id WHERE p.active AND x.quantity_remaining > 0
                       AND x.expiration_date = %(t)s GROUP BY p.id""", {"t": ref + dt.timedelta(days=1)}):
        notify(db, "EXPIRING_TOMORROW", "CRITICAL", None, p["id"], f"Expires tomorrow: {p['name']}", f"Sabah bitir: {p['name']}",
               f"{p['quantity']} units expire tomorrow.", f"{p['quantity']} ədədin son istifadə tarixi sabahdır.",
               f"EXP1:{p['id']}:{ref}")
    for p in db.all("""SELECT p.id, p.name FROM products p JOIN inventory i ON i.product_id = p.id
                       WHERE p.active AND i.quantity = 0"""):
        notify(db, "OUT_OF_STOCK", "WARNING", None, p["id"], f"Out of stock: {p['name']}", f"Stok bitib: {p['name']}",
               "No units left.", "Heç bir ədəd qalmayıb.", f"OOS:{p['id']}:{ref}")
    for p in db.all("""SELECT p.id, p.name, p.expiration_date, i.quantity FROM products p JOIN inventory i ON i.product_id = p.id
                       WHERE p.active AND i.quantity > 0 AND p.expiration_date BETWEEN %(r)s AND %(s)s""",
                    {"r": ref, "s": ref + dt.timedelta(days=t.soon)}):
        status = expiration_status(p["expiration_date"], ref, t.critical, t.soon)
        days = (p["expiration_date"] - ref).days
        crit = status == "CRITICAL"
        notify(db, "EXPIRING_SOON", "CRITICAL" if crit else "WARNING", None, p["id"],
               ("Critical: " if crit else "Expiring soon: ") + p["name"],
               ("Kritik: " if crit else "Son istifadə tarixi yaxınlaşır: ") + p["name"],
               f"{p['quantity']} units expire in {days} day(s) ({p['expiration_date']}).",
               f"{p['quantity']} ədədin son istifadə tarixinə {days} gün qalıb ({p['expiration_date']}).",
               f"EXP:{status}:{p['id']}:{p['expiration_date']}")
    for p in db.all("""SELECT p.id, p.name, min(x.expiration_date) AS expiration_date, sum(x.quantity_remaining)::int AS quantity
                       FROM inventory_batches x JOIN products p ON p.id = x.product_id
                       WHERE p.active AND x.quantity_remaining > 0 AND x.expiration_date < %(r)s GROUP BY p.id""", {"r": ref}):
        notify(db, "EXPIRED", "CRITICAL", None, p["id"], f"Expired: {p['name']}", f"Vaxtı keçib: {p['name']}",
               f"{p['quantity']} expired units must be removed from sale and written off.",
               f"{p['quantity']} ədəd vaxtı keçmiş məhsul satışdan çıxarılmalı və silinməlidir.",
               f"EXPIRED:{p['id']}:{p['expiration_date']}")
    for p in db.all("""SELECT p.id, p.name, i.quantity, i.reorder_level FROM products p JOIN inventory i ON i.product_id = p.id
                       WHERE p.active AND i.quantity > 0 AND i.quantity <= i.reorder_level"""):
        notify(db, "CRITICAL_STOCK", "WARNING", None, p["id"], f"Low stock: {p['name']}", f"Az stok: {p['name']}",
               f"Only {p['quantity']} left (reorder level {p['reorder_level']}).",
               f"Cəmi {p['quantity']} ədəd qalıb (minimum səviyyə {p['reorder_level']}).",
               f"LOWSTOCK:{p['id']}:{ref}")
