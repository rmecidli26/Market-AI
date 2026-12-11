import datetime as dt
import io

import pytest
from openpyxl import Workbook, load_workbook

from app import excel


def _xlsx(rows):
    wb = Workbook()
    ws = wb.active
    for r in rows:
        ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


TODAY = dt.date(2026, 11, 24)
HEADER = ["Product name", "Brand", "Category", "Barcode", "Quantity", "Cost price", "Original price",
          "Expiration date", "Unit"]


def test_valid_and_invalid_rows():
    data = _xlsx([
        HEADER,
        ["  Milk   1L ", "Kənd Süd", "Dairy", "2000000000011", 100, 1.3, 2.0, "2026-11-27", "lt"],
        ["Old yogurt", "X", "Dairy", None, 5, 1, 2, "20.11.2026", "PCS"],          # expired
        ["Bad price", "X", "Dairy", None, 5, "abc", 2, None, "PCS"],               # bad number
        ["Milk 1L", "Kənd Süd", "Dairy", "2000000000011", 10, 1.3, 2.0, None, "L"],  # duplicate barcode
        [None, None, "Dairy", None, 1, 1, 2, None, None],                          # missing name
    ])
    res = excel.parse_products(data, today=TODAY)
    assert res["valid_structure"]
    rows = res["rows"]
    assert rows[0]["valid"] and rows[0]["data"]["name"] == "Milk 1L" and rows[0]["data"]["unit"] == "L"
    assert rows[0]["data"]["normalized_brand"] == "kend sud"
    assert rows[0]["data"]["current_price"] == 2.0
    codes = lambda r: {e["code"] for e in r["errors"]}
    assert "ALREADY_EXPIRED" in codes(rows[1])
    assert "INVALID_NUMBER" in codes(rows[2])
    assert "DUPLICATE_IN_FILE" in codes(rows[3])
    assert "MISSING_VALUE" in codes(rows[4])


def test_azerbaijani_headers_and_missing_columns():
    res = excel.parse_products(_xlsx([["Məhsul adı", "Kateqoriya", "Miqdar", "Maya dəyəri", "Satış qiyməti"],
                                      ["Çörək", "Bakery", 10, 0.4, 0.8]]), today=TODAY)
    assert res["valid_structure"] and res["rows"][0]["valid"]
    res = excel.parse_products(_xlsx([["Product name", "Quantity"], ["x", 1]]), today=TODAY)
    assert not res["valid_structure"]
    assert {"category", "cost_price", "original_price"} <= set(res["missing_columns"])


def test_rejects_non_xlsx():
    with pytest.raises(excel.ExcelFileError, match="NOT_XLSX"):
        excel.parse_products(b"name,category\nx,y")
    with pytest.raises(excel.ExcelFileError, match="EMPTY_FILE"):
        excel.parse_products(b"")


def test_competitor_parse_requires_source():
    res = excel.parse_competitors(_xlsx([
        ["Retailer", "Product name", "Price", "Source URL", "Checked at", "Package size", "Unit"],
        ["Shop A", "Milk 1L", 1.95, "https://shop.example/milk", "2026-11-23", 1, "L"],
        ["Shop B", "Milk 1L", 1.90, "somewhere", "2026-11-23", 1, "L"],
    ]), today=TODAY)
    assert res["rows"][0]["valid"]
    assert any(e["code"] == "SOURCE_MUST_BE_URL_OR_MANUAL" for e in res["rows"][1]["errors"])


def test_templates_roundtrip_and_export_red_font():
    wb = load_workbook(io.BytesIO(excel.product_template()))
    assert wb.sheetnames[0] == "Products" and wb.active["A1"].value == "product_id" and wb.active["B1"].value == "name"
    out = excel.export_table("Inventory", [{"key": "name", "header": "Product"}, {"key": "qty", "header": "Qty"}],
                             [{"name": "Coca-Cola 1L", "qty": 3, "is_boycott": True}, {"name": "Milk", "qty": 1}],
                             red_rule={"column": "name", "flag": "is_boycott"}, note="SYNTHETIC")
    ws = load_workbook(io.BytesIO(out)).active
    assert ws["A2"].font.color.rgb.endswith("DC2626")
    assert ws["A3"].font.color is None or not str(ws["A3"].font.color.rgb).endswith("DC2626")
