"""Category management: nested categories (one parent), descriptions (AZ/EN), images, safe delete."""
from __future__ import annotations

from .core import audit
from .db import Db
from .errors import ApiError
from .security import AuthUser

TREE_SQL = """
SELECT c.id, c.name, c.name_az AS "nameAz", c.parent_id AS "parentId", c.description, c.description_az AS "descriptionAz",
       c.image_url AS "imageUrl", c.perishable, c.default_elasticity::float AS "defaultElasticity", c.sort_order AS "sortOrder",
       c.created_at AS "createdAt", c.updated_at AS "updatedAt",
       (SELECT count(*) FROM products p WHERE p.category_id = c.id AND p.active)::int AS "productCount",
       (SELECT count(*) FROM products p JOIN categories s ON s.id = p.category_id
        WHERE (s.id = c.id OR s.parent_id = c.id) AND p.active)::int AS "totalProductCount",
       (SELECT count(*) FROM categories s WHERE s.parent_id = c.id)::int AS "childCount",
       (SELECT COALESCE(sum(i.quantity * p.cost_price), 0) FROM products p JOIN inventory i ON i.product_id = p.id
        JOIN categories s ON s.id = p.category_id WHERE (s.id = c.id OR s.parent_id = c.id) AND p.active)::float AS "stockValue",
       (SELECT g.id FROM discount_groups g WHERE g.category_id = c.id) AS "discountGroupId"
FROM categories c
"""


def list_all(db: Db, q: str | None = None, parent: int | None = None, top_only: bool = False) -> list[dict]:
    where, p = [], {}
    if q:
        where.append("(c.name ILIKE %(q)s OR c.name_az ILIKE %(q)s)")
        p["q"] = f"%{q.strip()}%"
    if parent is not None:
        where.append("c.parent_id = %(par)s")
        p["par"] = parent
    if top_only:
        where.append("c.parent_id IS NULL")
    return db.all(TREE_SQL + (" WHERE " + " AND ".join(where) if where else "") + " ORDER BY c.sort_order, c.name", p)


def get(db: Db, cid: int) -> dict:
    r = db.one(TREE_SQL + " WHERE c.id = %(id)s", {"id": cid})
    if r is None:
        raise ApiError.not_found("Category")
    return r


def _validate(db: Db, cid: int | None, body: dict) -> dict:
    name, name_az = (body.get("name") or "").strip(), (body.get("nameAz") or "").strip()
    if not name or not name_az:
        raise ApiError.bad("VALIDATION_ERROR", "Name in English and Azerbaijani is required",
                           [{"field": "name", "code": "REQUIRED"}] if not name else [{"field": "nameAz", "code": "REQUIRED"}])
    if len(name) > 100 or len(name_az) > 100:
        raise ApiError.bad("VALIDATION_ERROR", "Name is too long")
    if db.val("SELECT 1 FROM categories WHERE lower(name) = lower(%(n)s) AND id <> COALESCE(%(id)s, -1)", {"n": name, "id": cid}):
        raise ApiError.conflict("CATEGORY_EXISTS", "A category with this name already exists")
    parent = body.get("parentId") or None
    if parent is not None:
        par = db.one("SELECT id, parent_id FROM categories WHERE id = %(p)s", {"p": parent})
        if par is None:
            raise ApiError.bad("UNKNOWN_PARENT", "Parent category not found")
        if cid is not None and (parent == cid or par["parent_id"] == cid):
            raise ApiError.bad("CATEGORY_CYCLE", "A category cannot be placed under itself")
        if par["parent_id"] is not None:
            raise ApiError.bad("CATEGORY_DEPTH", "Only two levels are supported (category > subcategory)")
        if cid is not None and db.val("SELECT 1 FROM categories WHERE parent_id = %(id)s", {"id": cid}):
            raise ApiError.bad("CATEGORY_DEPTH", "A category with subcategories cannot become a subcategory")
    el = body.get("defaultElasticity")
    return {"id": cid, "n": name, "a": name_az, "par": parent, "d": body.get("description"), "da": body.get("descriptionAz"),
            "per": bool(body.get("perishable", True)), "el": 1.5 if el in (None, "") else float(el),
            "so": int(body.get("sortOrder") or 0), "img": body.get("imageUrl")}


def create(db: Db, body: dict, actor: AuthUser) -> dict:
    p = _validate(db, None, body)
    cid = db.val("""INSERT INTO categories (name, name_az, parent_id, description, description_az, perishable, default_elasticity,
                      sort_order, image_url)
                    VALUES (%(n)s, %(a)s, %(par)s, %(d)s, %(da)s, %(per)s, %(el)s, %(so)s, %(img)s) RETURNING id""", p)
    audit(db, actor, "CATEGORY_CREATED", "CATEGORY", cid, {"name": p["n"], "parent": p["par"]})
    return get(db, cid)


def update(db: Db, cid: int, body: dict, actor: AuthUser) -> dict:
    get(db, cid)
    p = _validate(db, cid, body)
    db.exec("""UPDATE categories SET name = %(n)s, name_az = %(a)s, parent_id = %(par)s, description = %(d)s,
               description_az = %(da)s, perishable = %(per)s, default_elasticity = %(el)s, sort_order = %(so)s,
               image_url = COALESCE(%(img)s, image_url), updated_at = now() WHERE id = %(id)s""", p)
    audit(db, actor, "CATEGORY_UPDATED", "CATEGORY", cid, {"name": p["n"], "parent": p["par"]})
    from . import discounts
    discounts.run(db, "SETTINGS", actor)  # membership of discount groups may have changed
    return get(db, cid)


def set_image(db: Db, cid: int, url: str, actor: AuthUser) -> dict:
    get(db, cid)
    db.exec("UPDATE categories SET image_url = %(u)s, updated_at = now() WHERE id = %(id)s", {"u": url, "id": cid})
    audit(db, actor, "CATEGORY_IMAGE", "CATEGORY", cid, {"url": url})
    return get(db, cid)


def delete(db: Db, cid: int, actor: AuthUser) -> None:
    """Refused while products (also inactive ones, for history) or subcategories still use it - never cascades."""
    c = get(db, cid)
    used = db.val("SELECT count(*) FROM products WHERE category_id = %(id)s", {"id": cid})
    if used:
        raise ApiError.conflict("CATEGORY_IN_USE", f"{used} products use this category: move them first")
    if c["childCount"]:
        raise ApiError.conflict("CATEGORY_HAS_CHILDREN", "Delete or move its subcategories first")
    db.exec("UPDATE discount_groups SET category_id = NULL, active = FALSE WHERE category_id = %(id)s", {"id": cid})
    db.exec("DELETE FROM categories WHERE id = %(id)s", {"id": cid})
    audit(db, actor, "CATEGORY_DELETED", "CATEGORY", cid, {"name": c["name"]})


def assign(db: Db, cid: int, product_ids: list[int], actor: AuthUser) -> int:
    get(db, cid)
    n = db.exec("UPDATE products SET category_id = %(c)s, updated_at = now() WHERE id = ANY(%(ids)s)",
                {"c": cid, "ids": [int(x) for x in product_ids]})
    audit(db, actor, "PRODUCTS_ASSIGNED", "CATEGORY", cid, {"products": product_ids})
    from . import discounts
    discounts.run(db, "SETTINGS", actor)
    return n
