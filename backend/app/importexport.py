"""Excel import (preview + commit) and Excel exports, using OpenPyXL via app.excel."""
from __future__ import annotations

import datetime as dt
import json
from decimal import Decimal

from pydantic import ValidationError

from . import boycott, competitors, discounts, excel, tabular
from .core import Settings, audit, jdefault, notify
from .db import Db
from .errors import ApiError
from .normalize import normalize
from .products import change_stock, create_product, find_category, update_product
from .schemas import ProductRequest
from .security import AuthUser


def read_xlsx(filename: str | None, content: bytes, mapping: dict | None = None) -> bytes:
    """Accepts .xlsx, .xls, .csv and .sql uploads; everything is re-packed as an in-memory workbook (with the
    column mapping chosen in the UI applied) so the same validation runs for every format."""
    if not content:
        raise ApiError.bad("EMPTY_FILE", "The file is empty")
    if len(content) > excel.MAX_FILE_BYTES:
        raise ApiError(413, "FILE_TOO_LARGE", "File exceeds the 5 MB limit")
    try:
        kind = tabular.kind_of(filename)
        if kind == "xlsx" and content[:2] != b"PK":
            raise ApiError.bad("NOT_XLSX", "The file is not a valid .xlsx workbook")
        if kind == "xlsx" and not mapping:
            return content
        headers, rows = tabular.read_table(filename, content)
        return tabular.to_xlsx(tabular.rename(headers, mapping), rows)
    except tabular.TableError as exc:
        raise ApiError.bad(str(exc), "The file could not be read")


def file_headers(filename: str | None, content: bytes) -> dict:
    """Headers + first rows, for the column-mapping step of the import wizard."""
    try:
        headers, rows = tabular.read_table(filename, content)
    except tabular.TableError as exc:
        raise ApiError.bad(str(exc), "The file could not be read")
    fields = {k: [excel._header_key(h, excel.PRODUCT_COLUMNS) for h in headers] for k in ("products",)}
    return {"headers": headers, "sample": [list(r) for r in rows[:5]], "rows": len(rows),
            "suggested": dict(zip(headers, fields["products"])),
            "fields": [{"key": k, "required": req} for k, (_, req, _) in excel.PRODUCT_COLUMNS.items()]}


BOYCOTT_VALUES = {"restricted": "FORCE_RESTRICTED", "boycott": "FORCE_RESTRICTED", "boykot": "FORCE_RESTRICTED",
                  "yes": "FORCE_RESTRICTED", "beli": "FORCE_RESTRICTED", "true": "FORCE_RESTRICTED", "1": "FORCE_RESTRICTED",
                  "clear": "FORCE_CLEAR", "no": "FORCE_CLEAR", "xeyr": "FORCE_CLEAR", "false": "FORCE_CLEAR",
                  "0": "FORCE_CLEAR", "normal": "FORCE_CLEAR"}


def _parse(kind: str, content: bytes) -> dict:
    try:
        return excel.parse_products(content) if kind == "products" else excel.parse_competitors(content)
    except excel.ExcelFileError as exc:
        raise ApiError.bad(str(exc), "The Excel file could not be read")


def _result(filename, parsed, rows, valid, created, updated, commit) -> dict:
    return {"fileName": filename, "validStructure": True, "missingColumns": [],
            "unknownColumns": parsed.get("unknown_columns", []), "totalRows": len(rows), "validRows": valid,
            "errorRows": len(rows) - valid, "created": created, "updated": updated, "committed": commit, "rows": rows}


def _bad_structure(filename, parsed) -> dict:
    return {"fileName": filename, "validStructure": False, "missingColumns": parsed["missing_columns"],
            "unknownColumns": parsed.get("unknown_columns", []), "totalRows": 0, "validRows": 0, "errorRows": 0,
            "created": 0, "updated": 0, "committed": False, "rows": []}


def _save_job(db: Db, filename, kind, result, actor):
    db.exec("""INSERT INTO import_jobs (file_name, import_type, status, total_rows, imported_rows, error_rows, result_json, user_id)
               VALUES (%(f)s, %(k)s, 'COMPLETED', %(t)s, %(i)s, %(e)s, %(j)s, %(u)s)""",
            {"f": filename or "upload.xlsx", "k": kind, "t": result["totalRows"],
             "i": result["created"] + result["updated"], "e": result["errorRows"],
             "j": json.dumps([r for r in result["rows"] if not r["valid"]][:500], default=jdefault), "u": actor.id})


def import_products(db: Db, filename: str | None, content: bytes, commit: bool, actor: AuthUser,
                    mapping: dict | None = None, can_boycott: bool = False, source: str = "PRODUCTS") -> dict:
    parsed = _parse("products", read_xlsx(filename, content, mapping))
    if not parsed["valid_structure"]:
        return _bad_structure(filename, parsed)
    matcher = boycott.build_matcher(db)
    block_review = Settings(db).bool("boycott.block_under_review")
    rows, valid, created, updated = [], 0, 0, 0
    seen_ids: set[int] = set()
    with discounts.deferred(db, actor):
        for r in parsed["rows"]:
            d = dict(r["data"])
            errors, warnings = list(r["errors"]), list(r["warnings"])
            cat = find_category(db, d.get("category"))
            if cat is None and d.get("category"):
                errors.append({"field": "category", "code": "UNKNOWN_CATEGORY"})
            barcode, brand, name = d.get("barcode"), d.get("brand"), d.get("name") or ""
            pid = d.get("product_id")
            existing = None
            if pid is not None:
                if pid in seen_ids:
                    errors.append({"field": "product_id", "code": "DUPLICATE_IN_FILE"})
                seen_ids.add(pid)
                existing = db.one("SELECT * FROM products WHERE id = %(id)s", {"id": pid})
                if existing and barcode and existing["barcode"] and existing["barcode"] != barcode \
                        and db.val("SELECT 1 FROM products WHERE barcode = %(b)s AND id <> %(id)s", {"b": barcode, "id": pid}):
                    errors.append({"field": "barcode", "code": "BARCODE_BELONGS_TO_OTHER_PRODUCT"})
            if existing is None and barcode:
                existing = db.one("SELECT * FROM products WHERE barcode = %(b)s AND active", {"b": barcode})
            if existing is None and pid is None and not barcode:
                existing = db.one("""SELECT p.* FROM products p LEFT JOIN brands b ON b.id = p.brand_id WHERE p.active
                                     AND p.normalized_name = %(n)s AND (CASE WHEN %(nb)s = '' THEN p.brand_id IS NULL
                                     ELSE b.normalized_name = %(nb)s END) LIMIT 1""", {"n": normalize(name), "nb": normalize(brand)})
            if existing:
                warnings.append({"field": "product_id" if pid else "barcode" if barcode else "name", "code": "EXISTS_WILL_UPDATE"})
            override = None
            bs = (d.get("boycott_status") or "").strip()
            if bs:
                override = BOYCOTT_VALUES.get(normalize(bs).replace(" ", ""))
                if override is None:
                    errors.append({"field": "boycott_status", "code": "INVALID_BOYCOTT_STATUS"})
                elif not can_boycott:
                    warnings.append({"field": "boycott_status", "code": "BOYCOTT_STATUS_IGNORED_NO_PERMISSION"})
                    override = None
            br = boycott.preview(matcher, brand, name, barcode)
            status = {"FORCE_RESTRICTED": "RESTRICTED", "FORCE_CLEAR": "CLEAR"}.get(override, br.status)
            info = {"status": status, "reason": br.reason, "boycottBrand": br.match.entry.name if br.match else None,
                    "category": br.match.entry.category if br.match else None, "manual": override is not None}
            orig = d.get("original_price")
            cur = d.get("current_price") or orig
            blocked = status in ("RESTRICTED", "FLAGGED") or (status == "UNDER_REVIEW" and block_review)
            if blocked and orig is not None and cur is not None and cur < orig:
                d["current_price"] = cur = orig
                warnings.append({"field": "current_price", "code": "DISCOUNT_REMOVED_BOYCOTT"})
            req = None
            if not errors:
                exp = dt.date.fromisoformat(d["expiration_date"]) if d.get("expiration_date") else None
                dec = lambda v: None if v is None else Decimal(str(v))  # noqa: E731
                e = existing or {}
                try:
                    req = ProductRequest(
                        name=name, brand=brand, categoryId=cat["id"], supplierName=d.get("supplier"),
                        barcode=barcode or e.get("barcode"), description=d.get("description") or e.get("description"),
                        packageSize=dec(d.get("package_size")) or e.get("package_size"), unit=d.get("unit") or e.get("unit"),
                        costPrice=dec(d["cost_price"]), originalPrice=dec(orig), currentPrice=dec(cur),
                        minPrice=e.get("min_price"), expirationDate=None if existing else exp,
                        imageUrl=d.get("image_url"), initialStock=None if existing else (d.get("quantity") or 0),
                        reorderLevel=d.get("reorder_level"))
                except ValidationError as exc:
                    for err in exc.errors():
                        errors.append({"field": ".".join(str(x) for x in err["loc"]), "code": "INVALID_VALUE"})
            ok = not errors
            if ok:
                valid += 1
            if commit and ok:
                if existing is None:
                    target = create_product(db, req, actor, "IMPORT", forced_id=pid)["id"]
                    created += 1
                else:
                    target = existing["id"]
                    if not existing["active"]:
                        db.exec("UPDATE products SET active = TRUE WHERE id = %(id)s", {"id": target})
                    req = req.model_copy(update={"expirationDate": existing["expiration_date"]})
                    update_product(db, target, req, actor)
                    if d.get("quantity"):
                        exp = dt.date.fromisoformat(d["expiration_date"]) if d.get("expiration_date") else None
                        change_stock(db, target, "IMPORT", int(d["quantity"]), req.costPrice, f"IMPORT:{filename}",
                                     "File import", actor, expiration=exp, batch_code=d.get("batch_code"))
                    updated += 1
                if override:
                    db.exec("UPDATE products SET boycott_override = %(o)s WHERE id = %(id)s", {"o": override, "id": target})
                    boycott.evaluate_product(db, target)
            rows.append({"row": r["row"], "valid": ok, "action": "UPDATE" if existing else "CREATE", "data": d,
                         "errors": errors, "warnings": warnings, "boycott": info})
    result = _result(filename, parsed, rows, valid, created, updated, commit)
    if commit:
        _save_job(db, filename, source, result, actor)
        n, t = result["errorRows"], result["totalRows"]
        if n:
            notify(db, "IMPORT_ERROR", "WARNING", None, None, f"Import finished with errors: {filename}",
                   f"İdxal xətalarla başa çatdı: {filename}", f"{n} of {t} rows were rejected; {created + updated} saved.",
                   f"{t} sətirdən {n} rədd edildi; {created + updated} yadda saxlanıldı.")
        else:
            notify(db, "IMPORT_SUCCESS", "INFO", None, None, f"Import completed: {filename}", f"İdxal tamamlandı: {filename}",
                   f"{created} created, {updated} updated.", f"{created} yaradıldı, {updated} yeniləndi.")
        audit(db, actor, "PRODUCTS_IMPORTED", "IMPORT", filename, {"created": created, "updated": updated,
                                                                  "errors": result["errorRows"]})
    return result


def import_competitors(db: Db, filename: str | None, content: bytes, commit: bool, actor: AuthUser) -> dict:
    parsed = _parse("competitors", read_xlsx(filename, content))
    if not parsed["valid_structure"]:
        return _bad_structure(filename, parsed)
    rows, valid, created = [], 0, 0
    for r in parsed["rows"]:
        d = dict(r["data"])
        warnings = list(r["warnings"])
        ok = not r["errors"]
        if ok:
            valid += 1
            if commit:
                checked = dt.datetime.combine(dt.date.fromisoformat(d["checked_at"]), dt.time(12, 0)).astimezone()
                saved = competitors.save(db, {**d, "checked_at": checked}, "MANUAL_EXCEL")
                d["matchedProductId"] = saved["productId"]
                if saved["productId"] is None:
                    warnings.append({"field": "product_name", "code": "NO_MATCHING_PRODUCT"})
                created += 1
        rows.append({"row": r["row"], "valid": ok, "action": "CREATE", "data": d, "errors": r["errors"],
                     "warnings": warnings, "boycott": {}})
    result = _result(filename, parsed, rows, valid, created, 0, commit)
    if commit:
        _save_job(db, filename, "COMPETITOR_PRICES", result, actor)
        audit(db, actor, "COMPETITOR_PRICES_IMPORTED", "IMPORT", filename, {"saved": created})
    return result


def jobs(db: Db) -> list[dict]:
    return db.all("""SELECT id, file_name AS "fileName", import_type AS "importType", status, total_rows AS "totalRows",
                            imported_rows AS "importedRows", error_rows AS "errorRows", created_at AS "createdAt"
                     FROM import_jobs ORDER BY created_at DESC LIMIT 50""")


# ================================================================== exports
HEADERS = {
    "id": ("ID", "ID"), "name": ("Product", "Məhsul"), "brand": ("Brand", "Brend"), "category": ("Category", "Kateqoriya"),
    "barcode": ("Barcode", "Barkod"), "stock": ("Stock", "Stok"), "cost_price": ("Cost price", "Maya dəyəri"),
    "original_price": ("Original price", "İlkin qiymət"), "current_price": ("Current price", "Cari qiymət"),
    "expiration_date": ("Expiration date", "Son istifadə tarixi"), "days_left": ("Days left", "Qalan gün"),
    "boycott_status": ("Boycott status", "Boykot statusu"), "boycott_reason": ("Boycott reason", "Boykot səbəbi"),
    "supplier": ("Supplier", "Təchizatçı"), "synthetic": ("Synthetic demo data", "Sintetik demo məlumat"),
    "date": ("Date", "Tarix"), "quantity": ("Quantity", "Miqdar"), "unit_price": ("Unit price", "Vahid qiyməti"),
    "discount_pct": ("Discount %", "Endirim %"), "revenue": ("Revenue", "Gəlir"),
    "prediction_date": ("Prediction date", "Proqnoz tarixi"), "horizon_days": ("Horizon (days)", "Müddət (gün)"),
    "predicted_total_sales": ("Predicted sales", "Proqnoz satış"), "predicted_unsold": ("Predicted unsold", "Proqnoz qalıq"),
    "prob_unsold": ("P(unsold)", "Satılmama ehtimalı"), "method": ("Method", "Metod"),
    "model_version": ("Model version", "Model versiyası"), "actual_total_sales": ("Actual sales", "Faktiki satış"),
    "brand_name": ("Boycott brand", "Boykot brendi"), "parent_company": ("Parent company", "Ana şirkət"),
    "boycott_category": ("Boycott category", "Boykot kateqoriyası"), "reason": ("Reason", "Səbəb"),
    "verification_status": ("Verification", "Təsdiq statusu"), "active": ("Active", "Aktiv"),
    "source_title": ("Source", "Mənbə"), "source_url": ("Source URL", "Mənbə URL"),
    "date_verified": ("Date verified", "Təsdiq tarixi"), "last_updated": ("Last updated", "Son yenilənmə"),
    "aliases": ("Alternative names", "Alternativ adlar"), "affected_products": ("Products in store", "Mağazadakı məhsullar"),
}


def _render(title: str, keys: list[str], rows: list[dict], lang: str, red_column: str | None) -> bytes:
    i = 1 if lang == "az" else 0
    cols = [{"key": k, "header": HEADERS.get(k, (k, k))[i]} for k in keys]
    clean = [{k: (v if isinstance(v, (int, float, str, bool)) or v is None else
                  float(v) if isinstance(v, Decimal) else str(v)) for k, v in r.items()} for r in rows]
    note = None
    if any(r.get("synthetic") for r in rows):
        note = ("Diqqət: bu ixracda SİNTETİK demo məlumatlar var - real supermarket məlumatı deyil." if lang == "az"
                else "Note: this export contains SYNTHETIC demonstration data - not real supermarket data.")
    return excel.export_table(title, cols, clean, {"column": red_column, "flag": "is_boycott"} if red_column else None, note)


def export(db: Db, kind: str, lang: str, start: dt.date | None = None, end: dt.date | None = None) -> bytes:
    if kind == "inventory":
        rows = db.all("""SELECT p.id, p.name, b.name AS brand, c.name AS category, p.barcode, i.quantity AS stock, p.cost_price,
                                p.original_price, p.current_price, p.expiration_date, (p.expiration_date - CURRENT_DATE) AS days_left,
                                p.boycott_status, CASE WHEN p.boycott_status <> 'CLEAR' THEN p.boycott_match_reason END AS boycott_reason,
                                s.name AS supplier, p.is_synthetic AS synthetic, (p.boycott_status IN ('RESTRICTED', 'FLAGGED')) AS is_boycott, (p.boycott_status = 'UNDER_REVIEW') AS is_review
                         FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN brands b ON b.id = p.brand_id
                         LEFT JOIN inventory i ON i.product_id = p.id LEFT JOIN suppliers s ON s.id = p.supplier_id
                         WHERE p.active ORDER BY p.expiration_date NULLS LAST, p.name""")
        return _render("Inventory", ["id", "name", "brand", "category", "barcode", "stock", "cost_price", "original_price",
                                     "current_price", "expiration_date", "days_left", "boycott_status", "boycott_reason",
                                     "supplier", "synthetic"], rows, lang, "name")
    if kind == "sales":
        rows = db.all("""SELECT h.sale_date AS date, p.name, b.name AS brand, c.name AS category, h.quantity_sold AS quantity,
                                h.avg_selling_price AS unit_price, h.discount_pct, h.revenue, h.is_synthetic AS synthetic,
                                (p.boycott_status IN ('RESTRICTED', 'FLAGGED')) AS is_boycott, (p.boycott_status = 'UNDER_REVIEW') AS is_review
                         FROM historical_sales h JOIN products p ON p.id = h.product_id JOIN categories c ON c.id = p.category_id
                         LEFT JOIN brands b ON b.id = p.brand_id WHERE h.sale_date BETWEEN %(f)s AND %(t)s
                         ORDER BY h.sale_date DESC, p.name""",
                      {"f": start or dt.date.today() - dt.timedelta(days=90), "t": end or dt.date.today()})
        return _render("Sales", ["date", "name", "brand", "category", "quantity", "unit_price", "discount_pct", "revenue",
                                 "synthetic"], rows, lang, "name")
    if kind == "predictions":
        rows = db.all("""SELECT p.name, m.prediction_date, m.horizon_days, m.price_used AS current_price, m.discount_pct,
                                m.stock_at_prediction AS stock, m.predicted_total_sales, m.predicted_unsold, m.prob_unsold, m.method,
                                m.model_version, m.actual_total_sales, p.boycott_status, (p.boycott_status IN ('RESTRICTED', 'FLAGGED')) AS is_boycott, (p.boycott_status = 'UNDER_REVIEW') AS is_review
                         FROM ml_predictions m JOIN products p ON p.id = m.product_id
                         WHERE NOT m.superseded OR m.actual_total_sales IS NOT NULL ORDER BY m.created_at DESC LIMIT 5000""")
        return _render("AI predictions", ["name", "prediction_date", "horizon_days", "current_price", "discount_pct", "stock",
                                          "predicted_total_sales", "predicted_unsold", "prob_unsold", "method",
                                          "model_version", "actual_total_sales", "boycott_status"], rows, lang, "name")
    if kind == "boycott":
        rows = db.all("""SELECT bb.brand_name, bb.parent_company, bb.category AS boycott_category, bb.reason, bb.verification_status,
                                bb.active, s.title AS source_title, s.url AS source_url, bb.date_verified, bb.last_updated,
                                (SELECT string_agg(a.alias, ', ') FROM boycott_brand_aliases a WHERE a.boycott_brand_id = bb.id) AS aliases,
                                (SELECT count(*) FROM products p WHERE p.boycott_brand_id = bb.id AND p.active) AS affected_products
                         FROM boycott_brands bb LEFT JOIN boycott_sources s ON s.id = bb.primary_source_id
                         ORDER BY bb.category, bb.brand_name""")
        return _render("Boycott database", ["brand_name", "parent_company", "boycott_category", "reason", "verification_status",
                                            "active", "source_title", "source_url", "date_verified", "last_updated",
                                            "aliases", "affected_products"], rows, lang, None)
    raise ApiError.bad("BAD_REQUEST", "Unknown export")


# ================================================================== sales history + store context
SALES_SPEC = {
    "date": ("date", True, ["date", "sale date", "tarix", "satış tarixi", "satis tarixi"]),
    "barcode": ("barcode", False, ["barcode", "barkod", "code", "kod"]),
    "name": ("str", False, ["product", "product name", "name", "məhsul", "mehsul", "məhsul adı", "mehsul adi"]),
    "quantity": ("money", True, ["quantity", "qty", "units", "miqdar", "say", "satılan", "satilan"]),
    "unit_price": ("money", True, ["unit price", "price", "selling price", "qiymət", "qiymet", "satış qiyməti", "satis qiymeti"]),
    "original_price": ("money", False, ["original price", "regular price", "ilkin qiymət", "ilkin qiymet"]),
    "unit_cost": ("money", False, ["unit cost", "cost", "cost price", "maya dəyəri", "maya deyeri"]),
}
CONTEXT_SPEC = {
    "date": ("date", True, ["date", "tarix"]),
    "hour": ("int", False, ["hour", "saat"]),
    "temp_c": ("decimal", False, ["temp", "temperature", "temp c", "temperatur", "hava", "hava temperaturu"]),
    "precip_mm": ("decimal", False, ["precip", "precipitation", "rain", "yağış", "yagis"]),
    "customers": ("int", False, ["customers", "visitors", "traffic", "müştəri", "musteri", "müştəri sayı", "musteri sayi"]),
}


def _rows(filename, content, spec):
    try:
        headers, raw = tabular.read_table(filename, content)
    except tabular.TableError as exc:
        raise ApiError.bad(str(exc), "The file could not be read")
    mapping = {}
    for i, h in enumerate(headers):
        key = excel._header_key(str(h or ""), spec)
        if key and key not in mapping.values():
            mapping[i] = key
    missing = [k for k, (_, req, _) in spec.items() if req and k not in mapping.values()]
    out = []
    for n, r in enumerate(raw, start=2):
        values = {mapping[i]: r[i] for i in mapping if i < len(r)}
        clean, errors = excel._validate_common(spec, values, dt.date.today())
        out.append((n, clean, errors))
    unknown = [h for i, h in enumerate(headers) if i not in mapping and h]
    return missing, unknown, out


def _table_result(filename, missing, unknown, rows, saved, commit):
    valid = sum(1 for r in rows if r["valid"])
    return {"fileName": filename, "validStructure": not missing, "missingColumns": missing, "unknownColumns": unknown,
            "totalRows": len(rows), "validRows": valid, "errorRows": len(rows) - valid, "created": saved, "updated": 0,
            "committed": commit and not missing, "rows": rows[:2000]}


def import_sales(db: Db, filename: str | None, content: bytes, commit: bool, actor: AuthUser) -> dict:
    """Real sales history (one row per sale or per product-day) -> historical_sales, used by charts and the model."""
    missing, unknown, parsed = _rows(filename, content, SALES_SPEC)
    rows, agg = [], {}
    if not missing:
        by_code = {r["barcode"]: r for r in db.all("SELECT id, barcode, original_price, cost_price FROM products WHERE barcode IS NOT NULL")}
        by_name = {r["normalized_name"]: r for r in db.all("SELECT id, normalized_name, original_price, cost_price FROM products WHERE active")}
        for n, d, errors in parsed:
            p = by_code.get(d.get("barcode")) if d.get("barcode") else None
            if p is None and d.get("name"):
                p = by_name.get(normalize(d["name"]))
            if p is None and not errors:
                errors.append({"field": "barcode", "code": "UNKNOWN_PRODUCT"})
            if d.get("date") and d["date"] > dt.date.today():
                errors.append({"field": "date", "code": "FUTURE_DATE"})
            if not errors:
                k = (p["id"], d["date"])
                a = agg.setdefault(k, {"qty": 0.0, "rev": 0.0, "orig": 0.0, "cost": None})
                a["qty"] += d["quantity"]
                a["rev"] += d["quantity"] * d["unit_price"]
                a["orig"] = max(a["orig"], d.get("original_price") or float(p["original_price"]), d["unit_price"])
                a["cost"] = d.get("unit_cost") or a["cost"] or float(p["cost_price"])
            rows.append({"row": n, "valid": not errors, "action": "SALE", "data": {k: v for k, v in d.items()},
                         "errors": errors, "warnings": [], "boycott": {}})
    saved = 0
    if commit and not missing:
        for (pid, day), a in agg.items():
            qty = int(round(a["qty"]))
            if qty <= 0:
                continue
            avg = round(a["rev"] / a["qty"], 2)
            disc = round(max(0.0, (1 - avg / a["orig"]) * 100), 2) if a["orig"] else 0
            db.exec("""INSERT INTO historical_sales (product_id, sale_date, quantity_sold, avg_selling_price, original_price,
                         discount_pct, revenue, unit_cost, is_synthetic)
                       VALUES (%(p)s, %(d)s, %(q)s, %(a)s, %(o)s, %(disc)s, %(r)s, %(c)s, FALSE)
                       ON CONFLICT (product_id, sale_date) DO UPDATE SET quantity_sold = EXCLUDED.quantity_sold,
                         avg_selling_price = EXCLUDED.avg_selling_price, original_price = EXCLUDED.original_price,
                         discount_pct = EXCLUDED.discount_pct, revenue = EXCLUDED.revenue, unit_cost = EXCLUDED.unit_cost,
                         is_synthetic = FALSE""",
                    {"p": pid, "d": day, "q": qty, "a": avg, "o": round(a["orig"], 2), "disc": disc,
                     "r": round(a["rev"], 2), "c": a["cost"]})
            saved += 1
        audit(db, actor, "SALES_IMPORTED", "IMPORT", filename, {"productDays": saved})
    result = _table_result(filename, missing, unknown, rows, saved, commit)
    if commit and not missing:
        _save_job(db, filename, "SALES_HISTORY", result, actor)
    return result


def import_context(db: Db, filename: str | None, content: bytes, commit: bool, actor: AuthUser) -> dict:
    """Weather + customer counts per day (optionally per hour) -> daily_context / hourly_traffic."""
    missing, unknown, parsed = _rows(filename, content, CONTEXT_SPEC)
    rows, daily, hourly = [], {}, {}
    for n, d, errors in ([] if missing else parsed):
        if d.get("hour") is not None and not 0 <= d["hour"] <= 23:
            errors.append({"field": "hour", "code": "INVALID_HOUR"})
        if not errors:
            day = daily.setdefault(d["date"], {"temp_c": None, "precip_mm": None, "customers": None, "hourly_sum": 0})
            for k in ("temp_c", "precip_mm"):
                if d.get(k) is not None:
                    day[k] = d[k]
            if d.get("hour") is not None and d.get("customers") is not None:
                hourly[(d["date"], d["hour"])] = d["customers"]
                day["hourly_sum"] += d["customers"]
            elif d.get("customers") is not None:
                day["customers"] = d["customers"]
        rows.append({"row": n, "valid": not errors, "action": "CONTEXT", "data": d, "errors": errors, "warnings": [],
                     "boycott": {}})
    if commit and not missing:
        for day, v in daily.items():
            customers = v["customers"] if v["customers"] is not None else (v["hourly_sum"] or None)
            db.exec("""INSERT INTO daily_context (context_date, temp_c, precip_mm, customers, source, is_synthetic)
                       VALUES (%(d)s, %(t)s, %(p)s, %(c)s, 'IMPORT', FALSE)
                       ON CONFLICT (context_date) DO UPDATE SET temp_c = COALESCE(EXCLUDED.temp_c, daily_context.temp_c),
                         precip_mm = COALESCE(EXCLUDED.precip_mm, daily_context.precip_mm),
                         customers = COALESCE(EXCLUDED.customers, daily_context.customers), source = 'IMPORT',
                         is_synthetic = FALSE, updated_at = now()""",
                    {"d": day, "t": v["temp_c"], "p": v["precip_mm"], "c": customers})
        for (day, hour), c in hourly.items():
            db.exec("""INSERT INTO hourly_traffic (traffic_date, hour, customers, source, is_synthetic)
                       VALUES (%(d)s, %(h)s, %(c)s, 'IMPORT', FALSE)
                       ON CONFLICT (traffic_date, hour) DO UPDATE SET customers = EXCLUDED.customers, source = 'IMPORT',
                         is_synthetic = FALSE""", {"d": day, "h": hour, "c": c})
        audit(db, actor, "CONTEXT_IMPORTED", "IMPORT", filename, {"days": len(daily), "hours": len(hourly)})
    result = _table_result(filename, missing, unknown, rows, len(daily), commit)
    if commit and not missing:
        _save_job(db, filename, "STORE_CONTEXT", result, actor)
    return result
