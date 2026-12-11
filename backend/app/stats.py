"""Statistics for the BI page (cross-filtered in the browser) and exports for Power BI and Excel.

All figures come from recorded data (historical_sales, inventory write-offs, daily_context). The only modelled
figure is "profit without discount": for discounted product-days it estimates what would have happened at the
regular price using the category's price elasticity - units sold at full price = units x (1 - d)^e, the units that
would not have sold are counted as waste (their cost is lost). It is labelled as an estimate everywhere.
"""
from __future__ import annotations

import csv
import datetime as dt
import io
import json

from openpyxl import Workbook
from openpyxl.chart import BarChart, LineChart, Reference
from openpyxl.styles import Font, PatternFill

from .config import settings as env
from .db import Db
from .errors import ApiError

FACT_SQL = """
SELECT h.sale_date AS date, p.id AS product_id, p.barcode, p.name AS product, c.name AS category, c.name_az AS category_az,
       p.boycott_status AS boycott, h.quantity_sold AS units, h.revenue::float AS revenue,
       round(h.quantity_sold * COALESCE(h.unit_cost, p.cost_price), 2)::float AS cost,
       h.discount_pct::float AS discount_pct, h.original_price::float AS original_price,
       round(h.quantity_sold * (h.original_price - h.avg_selling_price), 2)::float AS discount_amount,
       -- modelled counterfactual (see module docstring)
       CASE WHEN h.discount_pct > 0 THEN round(
            h.quantity_sold * power(1 - h.discount_pct / 100.0, c.default_elasticity) * h.original_price
            - h.quantity_sold * COALESCE(h.unit_cost, p.cost_price), 2)::float
            ELSE round(h.revenue - h.quantity_sold * COALESCE(h.unit_cost, p.cost_price), 2)::float END AS profit_no_discount,
       x.temp_c::float AS temp_c, x.precip_mm::float AS precip_mm, x.customers, h.is_synthetic AS synthetic
FROM historical_sales h
JOIN products p ON p.id = h.product_id
JOIN categories c ON c.id = p.category_id
LEFT JOIN daily_context x ON x.context_date = h.sale_date
WHERE h.sale_date BETWEEN %(f)s AND %(t)s
ORDER BY h.sale_date, p.id
"""
COLUMNS = ["date", "productId", "category", "boycott", "units", "revenue", "cost", "profit", "profitNoDiscount",
           "discountPct", "discountAmount", "weekday", "tempC", "precipMm", "customers"]


def _range(start: dt.date | None, end: dt.date | None, days: int = 365) -> tuple[dt.date, dt.date]:
    end = end or dt.date.today()
    start = start or end - dt.timedelta(days=days - 1)
    if start > end:
        raise ApiError.bad("BAD_REQUEST", "from must be before to")
    if (end - start).days > 3 * 366:
        raise ApiError.bad("BAD_REQUEST", "At most 3 years at once")
    return start, end


def facts(db: Db, start: dt.date | None = None, end: dt.date | None = None) -> dict:
    """Compact fact table (arrays, not objects) + small dimensions; the page filters and aggregates it."""
    start, end = _range(start, end)
    rows = db.all(FACT_SQL, {"f": start, "t": end})
    products, cats = {}, {}
    data = []
    for r in rows:
        products.setdefault(r["product_id"], {"id": r["product_id"], "name": r["product"], "barcode": r["barcode"],
                                              "category": r["category"], "boycott": r["boycott"]})
        cats.setdefault(r["category"], r["category_az"])
        profit = round(r["revenue"] - r["cost"], 2)
        data.append([r["date"].isoformat(), r["product_id"], r["category"], r["boycott"], r["units"], r["revenue"], r["cost"],
                     profit, r["profit_no_discount"], r["discount_pct"], r["discount_amount"], r["date"].isoweekday(),
                     r["temp_c"], r["precip_mm"], r["customers"]])
    waste = db.all("""SELECT t.created_at::date AS date, t.product_id AS "productId", c.name AS category,
                             -t.quantity_change AS units,
                             round(-t.quantity_change * COALESCE(t.unit_cost, p.cost_price), 2)::float AS cost
                      FROM inventory_transactions t JOIN products p ON p.id = t.product_id JOIN categories c ON c.id = p.category_id
                      WHERE t.type = 'EXPIRED_WRITEOFF' AND t.created_at::date BETWEEN %(f)s AND %(t)s""", {"f": start, "t": end})
    hourly = db.all("""SELECT hour, (EXTRACT(ISODOW FROM traffic_date) >= 6) AS weekend, sum(customers)::int AS customers
                       FROM hourly_traffic WHERE traffic_date BETWEEN %(f)s AND %(t)s GROUP BY 1, 2 ORDER BY 1""",
                    {"f": start, "t": end})
    synthetic = bool(rows) and all(r["synthetic"] for r in rows)
    return {"from": start, "to": end, "columns": COLUMNS, "rows": data, "products": list(products.values()),
            "categories": [{"name": k, "nameAz": v} for k, v in sorted(cats.items())], "waste": waste, "hourly": hourly,
            "synthetic": synthetic,
            "note": ("Profit without discount is a model estimate (category price elasticity); all other figures are "
                     "recorded data.")}


# ------------------------------------------------------------------ exports
def _flat_rows(db: Db, start, end):
    return db.all(FACT_SQL, {"f": start, "t": end})


EXPORT_HEADERS = ["date", "product_id", "barcode", "product", "category", "boycott", "units", "revenue", "cost", "profit",
                  "profit_no_discount_estimate", "discount_pct", "discount_amount", "temp_c", "precip_mm", "customers",
                  "synthetic"]


def _export_values(r):
    return [r["date"].isoformat(), r["product_id"], r["barcode"], r["product"], r["category"], r["boycott"], r["units"],
            r["revenue"], r["cost"], round(r["revenue"] - r["cost"], 2), r["profit_no_discount"], r["discount_pct"],
            r["discount_amount"], r["temp_c"], r["precip_mm"], r["customers"], r["synthetic"]]


def export_csv(db: Db, start=None, end=None) -> bytes:
    start, end = _range(start, end)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(EXPORT_HEADERS)
    for r in _flat_rows(db, start, end):
        w.writerow(_export_values(r))
    return ("﻿" + buf.getvalue()).encode("utf-8")  # BOM: Excel opens UTF-8 (ə, ş, ç) correctly


def export_xlsx(db: Db, start=None, end=None, lang: str = "az") -> bytes:
    """Workbook for Excel / Power BI: Facts table + Monthly / Category summaries with native Excel charts."""
    start, end = _range(start, end)
    rows = _flat_rows(db, start, end)
    wb = Workbook()
    head_fill, head_font = PatternFill("solid", fgColor="344E41"), Font(bold=True, color="FFFFFF")

    def header(ws, cols):
        ws.append(cols)
        for c in ws[1]:
            c.fill, c.font = head_fill, head_font
        ws.freeze_panes = "A2"

    facts_ws = wb.active
    facts_ws.title = "Facts"
    header(facts_ws, EXPORT_HEADERS)
    for r in rows:
        facts_ws.append(_export_values(r))

    az = lang == "az"
    monthly, cats = {}, {}
    for r in rows:
        m = r["date"].strftime("%Y-%m")
        a = monthly.setdefault(m, [0.0, 0.0, 0.0, 0.0])
        profit = r["revenue"] - r["cost"]
        a[0] += r["revenue"]
        a[1] += profit
        a[2] += r["profit_no_discount"]
        a[3] += r["discount_amount"]
        cats.setdefault(r["category_az"] if az else r["category"], [0.0, 0.0])
        cats[r["category_az"] if az else r["category"]][0] += r["revenue"]
        cats[r["category_az"] if az else r["category"]][1] += profit

    ms = wb.create_sheet("Monthly")
    header(ms, ["Ay" if az else "Month", "Gəlir" if az else "Revenue", "Mənfəət (endirimlə)" if az else "Profit (with discount)",
                "Mənfəət endirimsiz (təxmini)" if az else "Profit without discount (est.)", "Endirim məbləği" if az else "Discount given"])
    for m in sorted(monthly):
        ms.append([m] + [round(x, 2) for x in monthly[m]])
    n = len(monthly) + 1
    if n > 1:
        ch = LineChart()
        ch.title = "Aylıq mənfəət: endirimlə və endirimsiz" if az else "Monthly profit: with vs without discount"
        ch.height, ch.width = 9, 22
        ch.add_data(Reference(ms, min_col=3, max_col=4, min_row=1, max_row=n), titles_from_data=True)
        ch.set_categories(Reference(ms, min_col=1, min_row=2, max_row=n))
        ms.add_chart(ch, "G2")
        ch2 = BarChart()
        ch2.title = "Aylıq gəlir" if az else "Monthly revenue"
        ch2.height, ch2.width = 9, 22
        ch2.add_data(Reference(ms, min_col=2, max_col=2, min_row=1, max_row=n), titles_from_data=True)
        ch2.set_categories(Reference(ms, min_col=1, min_row=2, max_row=n))
        ms.add_chart(ch2, "G22")

    cs = wb.create_sheet("Categories")
    header(cs, ["Kateqoriya" if az else "Category", "Gəlir" if az else "Revenue", "Mənfəət" if az else "Profit"])
    for k in sorted(cats, key=lambda x: -cats[x][0]):
        cs.append([k, round(cats[k][0], 2), round(cats[k][1], 2)])
    if len(cats):
        ch3 = BarChart()
        ch3.type = "bar"
        ch3.title = "Kateqoriyalar üzrə" if az else "By category"
        ch3.height, ch3.width = 9, 18
        ch3.add_data(Reference(cs, min_col=2, max_col=3, min_row=1, max_row=len(cats) + 1), titles_from_data=True)
        ch3.set_categories(Reference(cs, min_col=1, min_row=2, max_row=len(cats) + 1))
        cs.add_chart(ch3, "E2")

    info = wb.create_sheet("README")
    lines = [
        "Market AI export" if not az else "Market AI ixracı",
        f"{start.isoformat()} - {end.isoformat()}",
        ("'profit_no_discount_estimate' bir modelin təxminidir (kateqoriyanın qiymət elastikliyi); qalan rəqəmlər qeydə alınmış satışlardır."
         if az else "'profit_no_discount_estimate' is a model estimate (category price elasticity); everything else is recorded sales."),
        ("Power BI: Get data -> Excel workbook -> bu faylı seçin -> 'Facts' cədvəlini yükləyin." if az
         else "Power BI: Get data -> Excel workbook -> choose this file -> load the 'Facts' table."),
    ]
    if rows and all(r["synthetic"] for r in rows):
        lines.append("DİQQƏT: SİNTETİK demo məlumat - real supermarket məlumatı deyil." if az
                     else "NOTE: SYNTHETIC demo data - not real supermarket data.")
    for line in lines:
        info.append([line])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def powerbi_pbids() -> bytes:
    """A Power BI data-source file: double-click -> Power BI Desktop connects to the Market AI PostgreSQL database.
    Load the views bi_sales_fact and bi_waste_fact. No password is stored in the file (Power BI asks for it)."""
    server = env.db_host if env.db_port == 5432 else f"{env.db_host}:{env.db_port}"
    doc = {"version": "0.1", "connections": [{
        "details": {"protocol": "postgresql", "address": {"server": server, "database": env.db_name}},
        "options": {}, "mode": "Import"}]}
    return json.dumps(doc, indent=2).encode()
