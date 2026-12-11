"""Excel (.xlsx) parsing, validation, templates and exports - implemented with OpenPyXL.

The Java backend owns persistence and business rules that need the database (duplicates
against existing products, boycott matching). This module does file-level work: safe reading,
header mapping, type validation, cleaning/normalisation, in-file duplicate detection and
expiration date validation.
"""
from __future__ import annotations

import datetime as dt
import io
import re
from decimal import Decimal, InvalidOperation

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

from .normalize import clean_display_name, normalize

MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_ROWS = 10_000
UNITS = {"PCS", "KG", "G", "L", "ML"}
UNIT_ALIASES = {"ED": "PCS", "ƏDƏD": "PCS", "PIECE": "PCS", "PC": "PCS", "LT": "L", "LITR": "L", "LITER": "L",
                "LITRE": "L", "QR": "G", "GR": "G", "GRAM": "G", "KQ": "KG", "KILOGRAM": "KG"}


class ExcelFileError(ValueError):
    pass


# ---------- column specs: key -> (type, required, header aliases in EN/AZ) ----------
PRODUCT_COLUMNS: dict[str, tuple[str, bool, list[str]]] = {
    "product_id": ("int", False, ["product id", "id", "məhsul id", "mehsul id"]),
    "name": ("str", True, ["product name", "name", "məhsul adı", "mehsul adi", "ad"]),
    "brand": ("str", False, ["brand", "brend", "marka"]),
    "category": ("str", True, ["category", "kateqoriya"]),
    "barcode": ("barcode", False, ["barcode", "barkod", "ştrix kod", "strix kod"]),
    "description": ("str", False, ["description", "təsvir", "tesvir"]),
    "quantity": ("int", True, ["quantity", "stock", "stock quantity", "miqdar", "stok"]),
    "cost_price": ("money", True, ["cost price", "purchase price", "maya dəyəri", "maya deyeri", "alış qiyməti"]),
    "original_price": ("money", True, ["original price", "selling price", "satış qiyməti", "satis qiymeti"]),
    "current_price": ("money", False, ["current price", "cari qiymət", "cari qiymet"]),
    "expiration_date": ("date", False, ["expiration date", "expiry date", "son istifadə tarixi", "son istifade tarixi"]),
    "supplier": ("str", False, ["supplier", "təchizatçı", "techizatci"]),
    "package_size": ("decimal", False, ["package size", "size", "qablaşma ölçüsü", "olcu"]),
    "unit": ("unit", False, ["unit", "vahid"]),
    "reorder_level": ("int", False, ["reorder level", "minimum stock", "minimum stok"]),
    "image_url": ("str", False, ["image url", "product image url", "şəkil", "sekil", "şəkil url", "sekil url"]),
    "boycott_status": ("str", False, ["boycott status", "boykot statusu", "boykot statusu", "boykot"]),
    "batch_code": ("str", False, ["batch", "batch code", "partiya", "partiya kodu"]),
}

COMPETITOR_COLUMNS: dict[str, tuple[str, bool, list[str]]] = {
    "retailer_name": ("str", True, ["retailer", "retailer name", "market", "mağaza", "magaza"]),
    "product_name": ("str", True, ["product name", "name", "məhsul adı", "mehsul adi"]),
    "brand": ("str", False, ["brand", "brend"]),
    "barcode": ("barcode", False, ["barcode", "barkod"]),
    "price": ("money", True, ["price", "qiymət", "qiymet"]),
    "currency": ("str", False, ["currency", "valyuta"]),
    "package_size": ("decimal", False, ["package size", "size", "ölçü", "olcu"]),
    "unit": ("unit", False, ["unit", "vahid"]),
    "source_url": ("str", True, ["source url", "source", "mənbə", "menbe"]),
    "checked_at": ("date", True, ["checked at", "last checked", "date", "yoxlanma tarixi"]),
}


def _open(content: bytes):
    if not content:
        raise ExcelFileError("EMPTY_FILE")
    if len(content) > MAX_FILE_BYTES:
        raise ExcelFileError("FILE_TOO_LARGE")
    if content[:2] != b"PK":  # .xlsx is a zip container
        raise ExcelFileError("NOT_XLSX")
    try:
        return load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:
        raise ExcelFileError("UNREADABLE_XLSX") from exc


def _header_key(header: str, spec: dict) -> str | None:
    h = normalize(header)
    for key, (_, _, aliases) in spec.items():
        if h == normalize(key.replace("_", " ")) or h in {normalize(a) for a in aliases}:
            return key
    return None


def _convert(kind: str, value, today: dt.date):
    """Return (converted_value, error_code or None)."""
    if value is None or (isinstance(value, str) and not value.strip()):
        return None, None
    try:
        if kind == "str":
            return clean_display_name(value), None
        if kind == "barcode":
            s = str(int(value)) if isinstance(value, float) and value.is_integer() else clean_display_name(value)
            s = s.replace(" ", "")
            return (s, None) if re.fullmatch(r"\d{6,14}", s) else (s, "INVALID_BARCODE")
        if kind == "int":
            f = float(value)
            if not f.is_integer() or f < 0:
                return value, "INVALID_INTEGER"
            return int(f), None
        if kind in ("money", "decimal"):
            d = Decimal(str(value).replace(",", ".").replace("AZN", "").replace("₼", "").strip())
            if d < 0:
                return value, "NEGATIVE_NUMBER"
            return float(d.quantize(Decimal("0.01")) if kind == "money" else d), None
        if kind == "unit":
            u = clean_display_name(value).upper()
            u = UNIT_ALIASES.get(u, u)
            return (u, None) if u in UNITS else (u, "INVALID_UNIT")
        if kind == "date":
            if isinstance(value, dt.datetime):
                return value.date(), None
            if isinstance(value, dt.date):
                return value, None
            s = str(value).strip()
            for fmt in ("%Y-%m-%d", "%d.%m.%Y", "%d/%m/%Y", "%Y/%m/%d"):
                try:
                    return dt.datetime.strptime(s, fmt).date(), None
                except ValueError:
                    continue
            return value, "INVALID_DATE"
    except (ValueError, InvalidOperation, TypeError):
        return value, "INVALID_NUMBER" if kind in ("int", "money", "decimal") else "INVALID_VALUE"
    return value, None


def _read_rows(content: bytes, spec: dict):
    wb = _open(content)
    ws = wb.worksheets[0]
    rows = ws.iter_rows(values_only=True)
    try:
        header = next(rows)
    except StopIteration:
        raise ExcelFileError("NO_HEADER")
    mapping: dict[int, str] = {}
    unknown: list[str] = []
    for idx, h in enumerate(header):
        if h is None or str(h).strip() == "":
            continue
        key = _header_key(str(h), spec)
        if key and key not in mapping.values():
            mapping[idx] = key
        else:
            unknown.append(str(h))
    missing = [k for k, (_, req, _) in spec.items() if req and k not in mapping.values()]
    body = []
    for n, raw in enumerate(rows, start=2):
        if raw is None or all(v is None or str(v).strip() == "" for v in raw):
            continue
        if len(body) >= MAX_ROWS:
            raise ExcelFileError("TOO_MANY_ROWS")
        body.append((n, {mapping[i]: raw[i] for i in mapping if i < len(raw)}))
    wb.close()
    return mapping, missing, unknown, body


def _validate_common(spec, values, today):
    clean, errors = {}, []
    for key, (kind, required, _) in spec.items():
        v, err = _convert(kind, values.get(key), today)
        if err:
            errors.append({"field": key, "code": err, "value": str(values.get(key))})
        elif v is None and required:
            errors.append({"field": key, "code": "MISSING_VALUE"})
        clean[key] = v if not err else None
    return clean, errors


def parse_products(content: bytes, today: dt.date | None = None) -> dict:
    today = today or dt.date.today()
    mapping, missing, unknown, body = _read_rows(content, PRODUCT_COLUMNS)
    if missing:
        return {"valid_structure": False, "missing_columns": missing, "unknown_columns": unknown, "rows": []}
    out, seen = [], {}
    for row_no, values in body:
        clean, errors = _validate_common(PRODUCT_COLUMNS, values, today)
        warnings = []
        if clean.get("current_price") is None and clean.get("original_price") is not None:
            clean["current_price"] = clean["original_price"]
        if clean.get("original_price") is not None and clean["original_price"] <= 0:
            errors.append({"field": "original_price", "code": "MUST_BE_POSITIVE"})
        if clean.get("cost_price") is not None and clean.get("original_price") and clean["cost_price"] > clean["original_price"]:
            warnings.append({"field": "cost_price", "code": "COST_ABOVE_PRICE"})
        exp = clean.get("expiration_date")
        if exp is not None:
            if exp < today:
                errors.append({"field": "expiration_date", "code": "ALREADY_EXPIRED", "value": exp.isoformat()})
            elif exp > today + dt.timedelta(days=365 * 5):
                warnings.append({"field": "expiration_date", "code": "EXPIRY_TOO_FAR"})
        for opt in ("brand", "barcode", "expiration_date", "supplier"):
            if clean.get(opt) is None and not any(e["field"] == opt for e in errors):
                warnings.append({"field": opt, "code": "MISSING_OPTIONAL"})
        clean["unit"] = clean.get("unit") or "PCS"
        clean["normalized_name"] = normalize(clean.get("name"))
        clean["normalized_brand"] = normalize(clean.get("brand"))
        dup_key = clean.get("barcode") or f"{clean['normalized_name']}|{clean['normalized_brand']}|{clean.get('package_size')}"
        if dup_key in seen:
            errors.append({"field": "barcode" if clean.get("barcode") else "name", "code": "DUPLICATE_IN_FILE",
                           "value": f"row {seen[dup_key]}"})
        else:
            seen[dup_key] = row_no
        if exp is not None:
            clean["expiration_date"] = exp.isoformat()
        out.append({"row": row_no, "data": clean, "errors": errors, "warnings": warnings,
                    "valid": not errors})
    return {"valid_structure": True, "missing_columns": [], "unknown_columns": unknown, "rows": out}


def parse_competitors(content: bytes, today: dt.date | None = None) -> dict:
    today = today or dt.date.today()
    mapping, missing, unknown, body = _read_rows(content, COMPETITOR_COLUMNS)
    if missing:
        return {"valid_structure": False, "missing_columns": missing, "unknown_columns": unknown, "rows": []}
    out = []
    for row_no, values in body:
        clean, errors = _validate_common(COMPETITOR_COLUMNS, values, today)
        if clean.get("price") is not None and clean["price"] <= 0:
            errors.append({"field": "price", "code": "MUST_BE_POSITIVE"})
        cur = (clean.get("currency") or "AZN").upper()
        if not re.fullmatch(r"[A-Z]{3}", cur):
            errors.append({"field": "currency", "code": "INVALID_CURRENCY"})
        clean["currency"] = cur
        if clean.get("checked_at") is not None:
            if clean["checked_at"] > today:
                errors.append({"field": "checked_at", "code": "FUTURE_DATE"})
            clean["checked_at"] = clean["checked_at"].isoformat()
        src = clean.get("source_url") or ""
        if src and not re.match(r"^(https?://|manual:)", src):
            errors.append({"field": "source_url", "code": "SOURCE_MUST_BE_URL_OR_MANUAL"})
        clean["normalized_name"] = normalize(clean.get("product_name"))
        out.append({"row": row_no, "data": clean, "errors": errors, "warnings": [], "valid": not errors})
    return {"valid_structure": True, "missing_columns": [], "unknown_columns": unknown, "rows": out}


# ---------- templates & exports ----------
HEADER_FILL = PatternFill("solid", fgColor="0F1E3D")
HEADER_FONT = Font(bold=True, color="FFFFFF")
RED_FONT = Font(color="DC2626", bold=True)
GREEN_FONT = Font(color="15803D", bold=True)
ORANGE_FONT = Font(color="C2410C", bold=True)


def _style_header(ws, ncols):
    for c in range(1, ncols + 1):
        cell = ws.cell(row=1, column=c)
        cell.fill, cell.font = HEADER_FILL, HEADER_FONT
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(c)].width = 22
    ws.freeze_panes = "A2"


def _template(spec: dict, example_rows: list[list], instructions: list[tuple[str, str]], title: str) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = title
    headers = [k for k in spec]
    ws.append(headers)
    for r in example_rows:
        ws.append(r)
    _style_header(ws, len(headers))
    if "unit" in headers:
        col = get_column_letter(headers.index("unit") + 1)
        dv = DataValidation(type="list", formula1='"PCS,KG,G,L,ML"', allow_blank=True)
        ws.add_data_validation(dv)
        dv.add(f"{col}2:{col}{MAX_ROWS}")
    info = wb.create_sheet("Instructions - Təlimat")
    info.append(["Column / Sütun", "Required / Məcburi", "Accepted headers / Qəbul edilən başlıqlar"])
    for key, (kind, req, aliases) in spec.items():
        info.append([key, "YES / BƏLİ" if req else "no / xeyr", ", ".join(aliases) + f"  [{kind}]"])
    info.append([])
    for en, az in instructions:
        info.append([en, "", az])
    _style_header(info, 3)
    info.column_dimensions["C"].width = 70
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def product_template() -> bytes:
    soon = (dt.date.today() + dt.timedelta(days=10)).isoformat()
    return _template(
        PRODUCT_COLUMNS,
        [[None, "Pasteurized Milk 1L (EXAMPLE - delete this row)", "Example Brand", "Dairy", "2000000000999",
          "Example row", 50, 1.30, 2.00, 2.00, soon, "Example Supplier", 1, "L", 10, None, None, None]],
        [("Dates: YYYY-MM-DD or DD.MM.YYYY. Expired items are rejected.",
          "Tarix: YYYY-MM-DD və ya DD.MM.YYYY. Vaxtı keçmiş məhsullar qəbul edilmir."),
         ("Prices in AZN. Use a dot or comma for decimals.", "Qiymətlər AZN ilə. Onluq üçün nöqtə və ya vergül."),
         ("Category must match an existing category name (EN or AZ).",
          "Kateqoriya mövcud kateqoriya adına uyğun olmalıdır (EN və ya AZ)."),
         ("Brands are checked against the boycott database during import.",
          "İdxal zamanı brendlər boykot bazası ilə yoxlanılır."),
         ("product_id: leave empty for new products; an existing ID updates that product.",
          "product_id: yeni məhsul üçün boş qoyun; mövcud ID həmin məhsulu yeniləyir."),
         ("boycott_status (admins only): RESTRICTED or CLEAR sets the status by hand; empty = automatic check.",
          "boycott_status (yalnız admin): RESTRICTED və ya CLEAR statusu əl ilə təyin edir; boş = avtomatik yoxlama.")],
        "Products",
    )


def competitor_template() -> bytes:
    return _template(
        COMPETITOR_COLUMNS,
        [["EXAMPLE Retailer (delete this row)", "Pasteurized Milk 1L", "Example Brand", "2000000000999", 1.95, "AZN",
          1, "L", "https://example.com/product-page", dt.date.today().isoformat()]],
        [("Only enter prices you actually observed. source_url must be the page you checked, or 'manual:<note>'.",
          "Yalnız real müşahidə etdiyiniz qiymətləri daxil edin. source_url yoxladığınız səhifə və ya 'manual:<qeyd>' olmalıdır."),
         ("package_size + unit are used to compare equal quantities (price per L / KG / PCS).",
          "package_size + unit eyni miqdarları müqayisə etmək üçün istifadə olunur (L / KG / ədəd üzrə qiymət).")],
        "Competitor prices",
    )


def export_table(title: str, columns: list[dict], rows: list[dict], red_rule: dict | None = None,
                 note: str | None = None) -> bytes:
    """columns: [{"key": "name", "header": "Product"}]; red_rule: {"column": "name", "flag": "is_boycott"}."""
    wb = Workbook()
    ws = wb.active
    ws.title = re.sub(r"[\\/*?:\[\]]", "", title)[:31] or "Export"
    ws.append([c["header"] for c in columns])
    _style_header(ws, len(columns))
    red_col = None
    if red_rule:
        keys = [c["key"] for c in columns]
        red_col = keys.index(red_rule["column"]) + 1 if red_rule.get("column") in keys else None
    for r in rows:
        values = []
        for c in columns:
            v = r.get(c["key"])
            if isinstance(v, (list, dict)):
                v = str(v)
            values.append(v)
        ws.append(values)
        if red_col:
            # boycott products red, products under review orange, normal products green
            if r.get(red_rule.get("flag")):
                font = RED_FONT
            elif r.get("is_review"):
                font = ORANGE_FONT
            else:
                font = GREEN_FONT
            ws.cell(row=ws.max_row, column=red_col).font = font
    if note:
        ws.append([])
        ws.append([note])
        ws.cell(row=ws.max_row, column=1).font = Font(italic=True, color="64748B")
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
