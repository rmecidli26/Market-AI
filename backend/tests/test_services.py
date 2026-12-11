"""End-to-end service tests against a real PostgreSQL with all migrations and the synthetic demo data."""
from __future__ import annotations

import datetime as dt
from decimal import Decimal

import pytest

from app import auth, boycott, dashboard, importexport, ml_service, products, recommendations, stats, warehouse
from app.errors import ApiError
from app.schemas import ProductRequest, SaleItem, SaleRequest
from app.security import AuthUser, parse_token

pytestmark = pytest.mark.usefixtures("pg")

ADMIN = AuthUser(None, "admin@test", "ADMIN")
BARCODE = {"milk": "2000000000011", "croissant": "2000000000097", "ulker": "2000000000103", "eti": "2000000000110",
           "coke": "2000000000134", "pepsi": "2000000000141", "doritos": "2000000000257"}


def pid(db, key):
    return db.val("SELECT id FROM products WHERE barcode = %(b)s", {"b": BARCODE[key]})


@pytest.fixture(scope="module")
def admin(pg):
    with pg.transaction() as db:
        auth.ensure_user(db, "admin@test.local", "Admin12345", "Admin", "ADMIN")
        u = db.one("SELECT id, email FROM users WHERE email = 'admin@test.local'")
        boycott.reevaluate_all(db)
    return AuthUser(u["id"], u["email"], "ADMIN")


def test_migrations_and_demo_data(pg):
    with pg.transaction() as db:
        assert db.val("SELECT count(*) FROM schema_migrations") == 9
        assert db.val("SELECT count(*) FROM products") == 25
        assert db.val("SELECT bool_and(is_synthetic) FROM historical_sales")


def test_boycott_statuses(pg, admin):
    with pg.transaction() as db:
        st = {k: db.val("SELECT boycott_status FROM products WHERE barcode = %(b)s", {"b": b}) for k, b in BARCODE.items()}
    assert st["ulker"] == "RESTRICTED"
    assert st["eti"] == "CLEAR"          # unverified claim, rejected -> never flagged
    assert st["coke"] == "RESTRICTED"
    assert st["pepsi"] == "RESTRICTED"
    assert st["doritos"] == "UNDER_REVIEW"  # product-name match only -> needs admin review
    assert st["milk"] == "CLEAR"


def test_manual_discount_blocked_for_restricted(pg, admin):
    with pg.transaction() as db:
        p = products.get_row(db, pid(db, "ulker"))
        req = ProductRequest(name=p["name"], brand="Ülker", categoryId=p["category_id"], costPrice=p["cost_price"],
                             originalPrice=p["original_price"], currentPrice=p["original_price"] * Decimal("0.7"),
                             expirationDate=p["expiration_date"], barcode=p["barcode"])
        with pytest.raises(ApiError) as e:
            products.update_product(db, p["id"], req, admin)
        assert e.value.code == "PRICING_RESTRICTED"
        db.conn.rollback()


def test_expired_batches_are_never_sold(pg, admin):
    """Croissant has an expired batch and a fresh one: only the fresh batch is sold; a product with only
    expired stock cannot be sold at all."""
    with pg.transaction() as db:
        pid_ = pid(db, "croissant")
        sellable = products.sellable_quantity(db, pid_)
        expired_before = db.val("""SELECT sum(quantity_remaining) FROM inventory_batches WHERE product_id = %(p)s
                                   AND expiration_date < CURRENT_DATE""", {"p": pid_})
        assert sellable > 0 and expired_before > 0
        assert products.get_product(db, pid_)["expirationStatus"] != "EXPIRED"  # not fully expired
        products.record_sale(db, SaleRequest(items=[SaleItem(productId=pid_, quantity=2)]), admin)
        assert products.sellable_quantity(db, pid_) == sellable - 2
        assert db.val("""SELECT sum(quantity_remaining) FROM inventory_batches WHERE product_id = %(p)s
                         AND expiration_date < CURRENT_DATE""", {"p": pid_}) == expired_before
        with pytest.raises(ApiError) as e:
            products.record_sale(db, SaleRequest(items=[SaleItem(productId=pid_, quantity=sellable)]), admin)
        assert e.value.code == "INSUFFICIENT_STOCK"
        db.conn.rollback()
    with pg.transaction() as db:
        milk = pid(db, "milk")
        db.exec("UPDATE inventory_batches SET expiration_date = CURRENT_DATE - 1 WHERE product_id = %(p)s", {"p": milk})
        products.sync_expiry(db, milk)
        with pytest.raises(ApiError) as e:
            products.record_sale(db, SaleRequest(items=[SaleItem(productId=milk, quantity=1)]), admin)
        assert e.value.code == "PRODUCT_EXPIRED"
        w = products.write_off_expired(db, milk, admin)
        assert w["quantityAfter"] == 0
        db.conn.rollback()


def test_sale_reduces_stock(pg, admin):
    with pg.transaction() as db:
        p = pid(db, "milk")
        before = db.val("SELECT quantity FROM inventory WHERE product_id = %(p)s", {"p": p})
        sale = products.record_sale(db, SaleRequest(items=[SaleItem(productId=p, quantity=2)]), admin)
        assert sale["items"][0]["quantity"] == 2
        assert db.val("SELECT quantity FROM inventory WHERE product_id = %(p)s", {"p": p}) == before - 2
        with pytest.raises(ApiError) as e:
            products.record_sale(db, SaleRequest(items=[SaleItem(productId=p, quantity=10**5)]), admin)
        assert e.value.code == "INSUFFICIENT_STOCK"
        db.conn.rollback()


def test_train_and_recommend(pg, admin):
    with pg.transaction() as db:
        r = ml_service.train_model(db)
        assert r["trained"] and r["synthetic"]
        assert set(r["all_metrics"]) >= {"linear_regression", "random_forest"}
    with pg.transaction() as db:
        g = recommendations.generate(db, admin)
        assert g["created"] >= 1 and g["forecasts"] >= g["created"]
        recs = recommendations.list_recs(db, "PENDING")
        ids = {x["productId"] for x in recs}
        for k in ("ulker", "coke", "pepsi", "doritos", "croissant"):
            assert pid(db, k) not in ids, k  # boycott / under review / expired never get a discount
        for x in recs:
            assert x["recommendedPrice"] >= Decimal("0.01")
            assert "AZN" in x["explanationEn"] and "AZN" in x["explanationAz"]
            assert x["scenarios"]
        rec = recs[0]
    with pg.transaction() as db:
        out = recommendations.approve(db, rec["id"], None, "ok", admin)
        assert out["status"] == "APPROVED"
        assert products.get_row(db, rec["productId"])["current_price"] == out["finalPrice"]
        with pytest.raises(ApiError):
            recommendations.approve(db, rec["id"], None, None, admin)
        db.conn.rollback()
    with pg.transaction() as db:
        acc = recommendations.accuracy(db)
        assert "openPredictions" in acc


def test_dashboard(pg, admin):
    with pg.transaction() as db:
        d = dashboard.dashboard(db)
        assert d["summary"]["totalProducts"] >= 25
        assert len(d["dailySales"]) == 30
        a = dashboard.analytics(db, 12)
        assert a["monthlySales"] and a["foodWaste"]


def test_auth_flow(pg):
    with pg.transaction() as db:
        u = auth.register(db, "new.staff@test.local", "New Staff", "Passw0rd!", "az")
        assert u["role"] == "READ_ONLY" and u["preferredLanguage"] == "az"
    with pg.transaction() as db:
        res = auth.login(db, "NEW.staff@test.local", "Passw0rd!")
        uid, ver = parse_token(res["token"])
        assert uid == u["id"]
        auth.logout(db, AuthUser(uid, u["email"], "READ_ONLY"))
        assert db.val("SELECT token_version FROM users WHERE id = %(i)s", {"i": uid}) == ver + 1
    for _ in range(5):
        with pytest.raises(ApiError):
            with pg.transaction() as db:
                auth.login(db, "new.staff@test.local", "wrong-password1")
    with pytest.raises(ApiError) as e:
        with pg.transaction() as db:
            auth.login(db, "new.staff@test.local", "Passw0rd!")
    assert e.value.code == "ACCOUNT_LOCKED"


def test_last_admin_protected(pg, admin):
    with pg.transaction() as db:
        # only one account left that can manage users -> it cannot be demoted or disabled
        db.exec("""UPDATE users SET enabled = FALSE WHERE id <> %(i)s AND role_id IN
                   (SELECT id FROM roles WHERE name IN ('ADMIN', 'SUPER_ADMIN'))""", {"i": admin.id})
        with pytest.raises(ApiError) as e:
            auth.update_user(db, AuthUser(admin.id, "x", "ADMIN"), admin.id, None, "STAFF", None)
        assert e.value.code == "LAST_ADMIN"
        db.conn.rollback()


def test_exports_and_templates(pg):
    from openpyxl import load_workbook
    import io
    with pg.transaction() as db:
        for kind in ("inventory", "sales", "predictions", "boycott"):
            for lang in ("en", "az"):
                wb = load_workbook(io.BytesIO(importexport.export(db, kind, lang)))
                assert wb.active.max_row >= 1


def test_import_preview_strips_boycott_discount(pg, admin):
    from openpyxl import Workbook
    import io
    with pg.transaction() as db:
        wb = Workbook()
        ws = wb.active
        ws.append(["name", "brand", "category", "cost_price", "original_price", "current_price", "quantity",
                   "expiration_date"])
        exp = (dt.date.today() + dt.timedelta(days=10)).isoformat()
        ws.append(["Ülker Test Biscuit", "Ülker", "Bakery", 1.0, 2.0, 1.5, 10, exp])
        ws.append(["Plain Bread", "LocalBake", "Bakery", 0.4, 0.9, 0.9, 20, exp])
        ws.append(["", "", "Nope", "x", "", "", "", ""])
        buf = io.BytesIO()
        wb.save(buf)
        res = importexport.import_products(db, "t.xlsx", buf.getvalue(), False, admin)
        assert res["validStructure"] and res["totalRows"] == 3 and res["errorRows"] == 1
        row = res["rows"][0]
        assert row["boycott"]["status"] == "RESTRICTED"
        assert row["data"]["current_price"] == row["data"]["original_price"]
        res = importexport.import_products(db, "t.xlsx", buf.getvalue(), True, admin)
        assert res["created"] == 2
        db.conn.rollback()


def test_boycott_and_normal_filters(pg, admin):
    from openpyxl import load_workbook
    import io
    with pg.transaction() as db:
        normal = products.search(db, None, None, None, "NOT_BOYCOTT", "name", "asc", 0, 100)["content"]
        boy = products.search(db, None, None, None, "BOYCOTT", "name", "asc", 0, 100)["content"]
        assert normal and all(p["boycott"]["status"] == "CLEAR" for p in normal)
        assert any(p["barcode"] == BARCODE["ulker"] for p in boy)
        assert all(p["boycott"]["status"] in ("RESTRICTED", "FLAGGED") for p in boy)
        ws = load_workbook(io.BytesIO(importexport.export(db, "inventory", "az"))).active
        colors = {ws.cell(r, 2).value: ws.cell(r, 2).font.color.rgb for r in range(2, ws.max_row + 1) if ws.cell(r, 2).value}
        milk = next(p["name"] for p in normal if p["barcode"] == BARCODE["milk"])
        ulker = next(p["name"] for p in boy if p["barcode"] == BARCODE["ulker"])
        assert colors[milk].endswith("15803D") and colors[ulker].endswith("DC2626")  # green / red


def test_stock_upload_csv_and_sql(pg, admin):
    exp = (dt.date.today() + dt.timedelta(days=20)).isoformat()
    csv_bytes = (f"name,brand,category,barcode,quantity,cost_price,original_price,expiration_date\n"
                 f"Ayran 0.5L,Kənd Süd,Dairy,4760000000028,30,0.45,0.80,{exp}\n").encode()
    sql_bytes = (f"INSERT INTO products (name, brand, category, barcode, quantity, cost_price, original_price, expiration_date) "
                 f"VALUES ('Pepsi Zero 0.5L', 'Pepsi', 'Beverages', '4760000000035', 24, 0.70, 1.20, '{exp}');").encode()
    with pg.transaction() as db:
        r1 = importexport.import_products(db, "stock.csv", csv_bytes, True, admin)
        r2 = importexport.import_products(db, "dump.sql", sql_bytes, True, admin)
        assert r1["created"] == 1 and r2["created"] == 1, (r1["rows"], r2["rows"])
        assert r2["rows"][0]["boycott"]["status"] == "RESTRICTED"
        ov = warehouse.overview(db, "all", q="4760000000028")
        assert ov["items"][0]["stock"] == 30 and ov["items"][0]["code"].startswith("MAI-")
        db.conn.rollback()


def test_sales_and_context_upload(pg, admin):
    day = (dt.date.today() - dt.timedelta(days=1)).isoformat()
    sales = f"date;barcode;quantity;unit_price\n{day};{BARCODE['milk']};5;1.80\n{day};{BARCODE['milk']};3;2.00\n{day};999999;1;1\n".encode()
    ctx = f"date,hour,temp_c,precip_mm,customers\n{day},,9.5,2,\n{day},18,,,140\n{day},19,,,120\n".encode()
    with pg.transaction() as db:
        r = importexport.import_sales(db, "pos.csv", sales, True, admin)
        assert r["created"] == 1 and r["errorRows"] == 1
        h = db.one("SELECT quantity_sold, revenue, discount_pct FROM historical_sales h JOIN products p ON p.id = h.product_id "
                   "WHERE p.barcode = %(b)s AND sale_date = %(d)s", {"b": BARCODE["milk"], "d": day})
        assert h["quantity_sold"] == 8 and float(h["revenue"]) == 15.0 and float(h["discount_pct"]) > 0
        c = importexport.import_context(db, "ctx.csv", ctx, True, admin)
        assert c["created"] == 1
        x = db.one("SELECT temp_c, customers, source FROM daily_context WHERE context_date = %(d)s", {"d": day})
        assert float(x["temp_c"]) == 9.5 and x["customers"] == 260 and x["source"] == "IMPORT"
        db.conn.rollback()


def test_warehouse_sold_unsold_split(pg, admin):
    with pg.transaction() as db:
        all_ = warehouse.overview(db, "all")
        sold = warehouse.overview(db, "sold")
        unsold = warehouse.overview(db, "unsold")
        assert len(sold["items"]) + len(unsold["items"]) == len(all_["items"]) == all_["counts"]["all"]
        assert all(i["unitsSold"] > 0 for i in sold["items"]) and all(i["unitsSold"] == 0 for i in unsold["items"])
        hidden = warehouse.overview(db, "all", show_boycott=False)
        assert all(i["boycottStatus"] not in ("RESTRICTED", "FLAGGED") for i in hidden["items"])


def test_stats_and_exports(pg):
    from openpyxl import load_workbook
    import io
    import json
    with pg.transaction() as db:
        f = stats.facts(db)
        assert f["rows"] and f["columns"][0] == "date" and f["synthetic"]
        i_p, i_np, i_d = f["columns"].index("profit"), f["columns"].index("profitNoDiscount"), f["columns"].index("discountPct")
        disc = [r for r in f["rows"] if r[i_d] > 0]
        assert disc and all(r[i_np] != r[i_p] for r in disc[:50])
        wb = load_workbook(io.BytesIO(stats.export_xlsx(db, lang="az")))
        assert {"Facts", "Monthly", "Categories", "README"} <= set(wb.sheetnames)
        assert wb["Monthly"]._charts
        assert stats.export_csv(db).startswith("﻿date,".encode())
        assert json.loads(stats.powerbi_pbids())["connections"][0]["details"]["protocol"] == "postgresql"


def test_recommendations_have_time_slots_and_context(pg, admin):
    with pg.transaction() as db:
        if ml_service.registry.active is None:
            ml_service.train_model(db)
        recommendations.generate(db, admin)
        recs = recommendations.list_recs(db, "PENDING")
        assert recs
        r = recs[0]
        assert r["slotSchedule"] and r["context"]["weekend"] in (True, False)
        cost = db.val("SELECT cost_price FROM products WHERE id = %(p)s", {"p": r["productId"]})
        assert all(Decimal(str(x["price"])) > cost for x in r["slotSchedule"])
        assert "Şərait" in r["explanationAz"]
