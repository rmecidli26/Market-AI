"""Market AI features against a real PostgreSQL: unified group discounts, batches, categories, SQL import/export,
permissions, Power BI configuration state, reports and dashboard."""
from __future__ import annotations

import datetime as dt
from decimal import Decimal

import pytest

from app import categories, discounts, powerbi, products, reports, sqlio
from app import importexport as ie
from app.errors import ApiError
from app.schemas import ProductRequest
from app.security import AuthUser, permissions_of

pytestmark = pytest.mark.usefixtures("pg")
TODAY = dt.date.today()


@pytest.fixture(scope="module")
def admin(pg):
    from app import auth
    with pg.transaction() as db:
        auth.ensure_user(db, "super@test.local", "Super12345", "Super", "SUPER_ADMIN")
        u = db.one("SELECT id, email FROM users WHERE email = 'super@test.local'")
    return AuthUser(u["id"], u["email"], "SUPER_ADMIN")


def _meat_group(db, admin, name="Test Meat", costs=None, stock=10):
    """Category + discount group + 5 products whose batches expire in 3, 11, 12, 13, 14 days."""
    c = categories.create(db, {"name": name, "nameAz": name + " AZ", "perishable": True}, admin)
    g = discounts.save_group(db, None, {"name": name, "nameAz": name + " AZ", "categoryId": c["id"], "stockAdjustment": False},
                             admin)
    ids = []
    for n, days in enumerate([3, 11, 12, 13, 14]):
        cost = (costs or [5] * 5)[n]
        p = products.create_product(db, ProductRequest(
            name=f"{name} {n}", categoryId=c["id"], costPrice=Decimal(str(cost)), originalPrice=Decimal("10.00"),
            expirationDate=TODAY + dt.timedelta(days=days), initialStock=stock, barcode=f"47{abs(hash(name)) % 10**8:08d}{n:02d}"),
            admin)
        ids.append(p["id"])
    discounts.run(db, "MANUAL", admin, [g["id"]])
    return c, g, ids


def test_unified_group_discount(pg, admin):
    with pg.transaction() as db:
        c, g, ids = _meat_group(db, admin)
        prices = {db.val("SELECT current_price FROM products WHERE id = %(i)s", {"i": i}) for i in ids}
        assert prices == {Decimal("8.00")}  # nearest = 3 days -> 20 % for ALL five, also the 14-day one
        over = next(x for x in discounts.overview(db)["groups"] if x["id"] == g["id"])
        assert over["calculatedPct"] == 20 and over["nearestExpiration"] == TODAY + dt.timedelta(days=3)
        assert {s["step"] for s in over["steps"]} >= {"members", "nearest", "tier"}
        hist = discounts.history(db, g["id"])
        assert len(hist) == 5 and all(h["newPct"] == 20 for h in hist)
        # running again creates no duplicate discount or history
        discounts.run(db, "MANUAL", admin, [g["id"]])
        assert len(discounts.history(db, g["id"])) == 5
        assert products.get_product(db, ids[0])["discountPct"] == Decimal("20.00")
        db.conn.rollback()


def test_rules_are_configurable_and_recalculate(pg, admin):
    with pg.transaction() as db:
        c, g, ids = _meat_group(db, admin, "Rule Meat")
        discounts.save_rules(db, [{"minDays": 0, "maxDays": 1, "discountPct": 40}, {"minDays": 2, "maxDays": 5, "discountPct": 25},
                                  {"minDays": 6, "maxDays": None, "discountPct": 0}], admin)
        assert db.val("SELECT current_price FROM products WHERE id = %(i)s", {"i": ids[4]}) == Decimal("7.50")
        with pytest.raises(ApiError) as e:
            discounts.save_rules(db, [{"minDays": 0, "maxDays": 5, "discountPct": 10}, {"minDays": 3, "maxDays": None, "discountPct": 5}],
                                 admin)
        assert e.value.code == "RULES_OVERLAP"
        db.conn.rollback()


def test_boycott_and_expired_excluded_and_floor(pg, admin):
    with pg.transaction() as db:
        c, g, ids = _meat_group(db, admin, "Floor Meat", costs=[5, 5, 5, 5, 8.5])
        # product 4 costs 8.50 of 10.00 -> at most 14 % for the WHOLE group (never below cost + 0.01)
        prices = [db.val("SELECT current_price FROM products WHERE id = %(i)s", {"i": i}) for i in ids]
        assert len(set(prices)) == 1 and prices[0] == Decimal("8.60")
        assert prices[4] >= Decimal("8.51")
        # boycott: restore the original price and leave the group, the others keep the group percentage
        db.exec("UPDATE products SET boycott_override = 'FORCE_RESTRICTED' WHERE id = %(i)s", {"i": ids[4]})
        from app import boycott
        boycott.evaluate_product(db, ids[4])
        discounts.run(db, "MANUAL", admin, [g["id"]])
        assert db.val("SELECT current_price FROM products WHERE id = %(i)s", {"i": ids[4]}) == Decimal("10.00")
        assert db.val("SELECT current_price FROM products WHERE id = %(i)s", {"i": ids[1]}) == Decimal("8.00")
        # expired stock only -> never discounted
        db.exec("UPDATE inventory_batches SET expiration_date = CURRENT_DATE - 1 WHERE product_id = %(i)s", {"i": ids[0]})
        products.sync_expiry(db, ids[0])
        discounts.run(db, "MANUAL", admin, [g["id"]])
        assert db.val("SELECT current_price FROM products WHERE id = %(i)s", {"i": ids[0]}) == Decimal("10.00")
        over = next(x for x in discounts.overview(db)["groups"] if x["id"] == g["id"])
        assert over["boycottExcluded"] == 1 and over["expiredExcluded"] == 1
        # nearest is now 11 days -> 5 %
        assert over["calculatedPct"] == 5
        db.conn.rollback()


def test_stock_adjustment_is_group_level(pg, admin):
    with pg.transaction() as db:
        c, g, ids = _meat_group(db, admin, "Stock Meat", stock=500)
        for i in ids:  # recorded sales: 1 unit/day -> heavily overstocked
            for d in range(1, 29):
                db.exec("""INSERT INTO historical_sales (product_id, sale_date, quantity_sold, avg_selling_price, original_price,
                             discount_pct, revenue) VALUES (%(p)s, CURRENT_DATE - %(d)s, 1, 10, 10, 0, 10)""", {"p": i, "d": d})
        discounts.save_group(db, g["id"], {"name": "Stock Meat", "nameAz": "Stock Meat AZ", "categoryId": c["id"],
                                           "stockAdjustment": True}, admin)
        prices = {db.val("SELECT current_price FROM products WHERE id = %(i)s", {"i": i}) for i in ids}
        assert prices == {Decimal("7.50")}  # 20 % + 5 points, identical for the whole group
        db.conn.rollback()


def test_batches_receive_and_expiry(pg, admin):
    with pg.transaction() as db:
        c, g, ids = _meat_group(db, admin, "Batch Meat")
        products.receive(db, ids[0], 7, None, "INV-9", TODAY + dt.timedelta(days=1), admin, batch_code="B-NEW")
        bs = products.batches(db, ids[0], "OPEN")
        assert len(bs) == 2 and bs[0]["batchCode"] == "B-NEW"
        assert products.get_product(db, ids[0])["expirationDate"] == TODAY + dt.timedelta(days=1)
        # the new batch expires tomorrow -> nearest date of the group is now 1 day -> 30 % for all
        assert {db.val("SELECT current_price FROM products WHERE id = %(i)s", {"i": i}) for i in ids} == {Decimal("7.00")}
        with pytest.raises(ApiError) as e:
            products.receive(db, ids[0], 1, None, None, TODAY + dt.timedelta(days=5), admin, batch_code="B-NEW")
        assert e.value.code == "DUPLICATE_BATCH"
        db.conn.rollback()


def test_categories_nested_and_safe_delete(pg, admin):
    with pg.transaction() as db:
        top = categories.create(db, {"name": "Organic", "nameAz": "Orqanik", "description": "x"}, admin)
        sub = categories.create(db, {"name": "Organic Fruit", "nameAz": "Orqanik meyvə", "parentId": top["id"]}, admin)
        with pytest.raises(ApiError) as e:
            categories.create(db, {"name": "Too deep", "nameAz": "Dərin", "parentId": sub["id"]}, admin)
        assert e.value.code == "CATEGORY_DEPTH"
        p = products.create_product(db, ProductRequest(name="Organic Apple", categoryId=sub["id"], costPrice=Decimal("1"),
                                                       originalPrice=Decimal("2")), admin)
        assert categories.get(db, top["id"])["totalProductCount"] == 1
        assert products.search(db, None, top["id"], None, None, "name", "asc", 0, 20)["totalElements"] == 1
        with pytest.raises(ApiError) as e:
            categories.delete(db, sub["id"], admin)
        assert e.value.code == "CATEGORY_IN_USE"
        with pytest.raises(ApiError) as e:
            categories.delete(db, top["id"], admin)
        assert e.value.code == "CATEGORY_HAS_CHILDREN"
        assert db.val("SELECT 1 FROM products WHERE id = %(i)s", {"i": p["id"]})  # nothing was cascaded
        db.conn.rollback()


def test_sql_export_import_roundtrip_and_security(pg, admin):
    with pg.transaction() as db:
        text = sqlio.export_products(db)
        assert text.count("INSERT INTO products") >= 1 and "DROP" not in text
        res = sqlio.import_products_sql(db, "p.sql", text.encode(), False, admin, True)
        assert res["validRows"] == res["totalRows"] > 0 and res["errorRows"] == 0
        assert all(r["action"] == "UPDATE" for r in res["rows"])  # same IDs -> updates, no duplicates
        cats_sql = sqlio.export_categories(db)
        r2 = sqlio.import_categories_sql(db, "c.sql", cats_sql.encode(), False, admin)
        assert r2["errors"] == [] and r2["wouldUpdate"] > 0
        for bad in [b"DROP TABLE products;", b"TRUNCATE products;", b"DELETE FROM products;",
                    b"INSERT INTO users (email) VALUES ('x');", b"INSERT INTO products (name) VALUES (lower('a'));"]:
            with pytest.raises(ApiError):
                sqlio.import_full(db, "bad.sql", bad, True, True, admin)
        for kind in ("products", "categories", "full"):
            assert "INSERT INTO" in sqlio.template(kind)
        db.conn.rollback()


def test_full_database_roundtrip(pg, admin):
    with pg.transaction() as db:
        full = sqlio.export_full(db)
        n_products = db.val("SELECT count(*) FROM products WHERE active")
        stock = db.val("SELECT sum(quantity) FROM inventory")
        with pytest.raises(ApiError) as e:
            sqlio.import_full(db, "full.sql", full.encode(), True, False, admin)
        assert e.value.code == "CONFIRM_OVERWRITE"
        prev = sqlio.import_full(db, "full.sql", full.encode(), False, False, admin)
        assert prev["tables"]["products"] == n_products and not prev["committed"]
        res = sqlio.import_full(db, "full.sql", full.encode(), True, True, admin)
        assert res["committed"] and db.val("SELECT count(*) FROM products WHERE active") == n_products
        assert db.val("SELECT sum(quantity) FROM inventory") == stock  # batches restored exactly
        db.conn.rollback()


def test_mapped_excel_import(pg, admin):
    from openpyxl import Workbook
    import io
    wb = Workbook()
    ws = wb.active
    ws.append(["Ad", "Qrup", "Alış", "Satış", "Say", "Bitmə", "Boykot"])
    ws.append(["Mapped Yogurt", "Dairy", 0.5, 1.0, 12, (TODAY + dt.timedelta(days=8)).isoformat(), "CLEAR"])
    buf = io.BytesIO()
    wb.save(buf)
    m = {"Ad": "name", "Qrup": "category", "Alış": "cost_price", "Satış": "original_price", "Say": "quantity",
         "Bitmə": "expiration_date", "Boykot": "boycott_status"}
    with pg.transaction() as db:
        h = ie.file_headers("x.xlsx", buf.getvalue())
        assert h["headers"][0] == "Ad"
        res = ie.import_products(db, "x.xlsx", buf.getvalue(), True, admin, mapping=m, can_boycott=True)
        assert res["created"] == 1, res["rows"]
        assert db.val("SELECT boycott_override FROM products WHERE name = 'Mapped Yogurt'") == "FORCE_CLEAR"
        db.conn.rollback()


def test_roles_and_permissions(pg):
    with pg.transaction() as db:
        sa, ad = permissions_of(db, "SUPER_ADMIN"), permissions_of(db, "ADMIN")
        assert "database.import" in sa and "database.import" not in ad and "users.manage" in ad
        ro = permissions_of(db, "READ_ONLY")
        assert ro == {"catalog.read", "reports.read"}
        assert "products.write" not in permissions_of(db, "ANALYST")
        assert "products.write" in permissions_of(db, "INVENTORY_MANAGER") == permissions_of(db, "MANAGER")


def test_powerbi_not_configured_is_explicit(pg, admin):
    st = powerbi.status()
    assert st["configured"] is False and "POWERBI_CLIENT_SECRET" in st["missing"]
    with pg.transaction() as db:
        with pytest.raises(ApiError) as e:
            powerbi.embed(db, "executive", admin)
        assert e.value.status == 503 and e.value.code == "POWERBI_NOT_CONFIGURED"


def test_reports_dashboard_and_bulk(pg, admin):
    with pg.transaction() as db:
        for kind in reports.KINDS:
            r = reports.run(db, kind, {"from": TODAY - dt.timedelta(days=60), "to": TODAY})
            assert "summary" in r and isinstance(r["rows"], list), kind
            content, _ = reports.export_xlsx(db, kind, {}, "az")
            assert content[:2] == b"PK"
        d = reports.dashboard(db)
        assert d["stats"]["totalProducts"] >= 25 and d["stats"]["categories"] >= 10 and d["hasSales"]
        e = reports.expiration_overview(db)
        assert e["buckets"]["expired"] >= 1  # croissant's old batch
        ids = products.search(db, None, None, None, None, "name", "asc", 0, 20, ids_only=True)["ids"][:3]
        assert products.bulk_update(db, ids, {"reorderLevel": 7}, admin) == 3
        with pytest.raises(ApiError):
            products.bulk_update(db, ids, {"costPrice": 1}, admin)
        assert products.search(db, None, None, None, None, "name", "asc", 0, 200, stock="LOW")["totalElements"] >= 0
        db.conn.rollback()


def test_boycott_never_keeps_discount(pg, admin):
    with pg.transaction() as db:
        uid = db.val("SELECT id FROM products WHERE barcode = '2000000000103'")  # Ülker (restricted)
        db.exec("UPDATE products SET current_price = original_price * 0.5 WHERE id = %(i)s", {"i": uid})
        from app import boycott
        boycott.evaluate_product(db, uid)
        r = db.one("SELECT current_price, original_price FROM products WHERE id = %(i)s", {"i": uid})
        assert r["current_price"] == r["original_price"]
        assert db.val("SELECT count(*) FROM boycott_status_history WHERE product_id = %(i)s", {"i": uid}) >= 1
        db.conn.rollback()


def test_batch_list_carries_product_and_bulk_write_off(pg, admin):
    from app.routers import market
    with pg.transaction() as db:
        c, g, ids = _meat_group(db, admin, name="WriteOff Meat")
        db.exec("UPDATE inventory_batches SET expiration_date = CURRENT_DATE - 1 WHERE product_id = %(p)s", {"p": ids[0]})
        products.sync_expiry(db, ids[0])
        rows = products.batches(db, ids[0], "EXPIRED")
        assert rows and rows[0]["productName"] == "WriteOff Meat 0" and rows[0]["daysLeft"] == -1
        assert {"boycottStatus", "currentPrice", "categoryName"} <= set(rows[0])
        res = market.write_off_all(user=admin, db=db)
        assert res["units"] >= 10 and products.batches(db, ids[0], "EXPIRED") == []
        # the batch history records the expiry
        assert db.val("SELECT count(*) FROM product_status_history WHERE product_id = %(p)s", {"p": ids[0]}) >= 1
        db.conn.rollback()


def test_product_search_stock_and_discount_filters(pg, admin):
    with pg.transaction() as db:
        c, g, ids = _meat_group(db, admin, name="Filter Meat")
        on = products.search(db, None, c["id"], None, None, "name", "asc", 0, 50, discount="ON")
        assert {p["id"] for p in on["content"]} == set(ids)
        assert products.search(db, None, c["id"], None, None, "name", "asc", 0, 50, discount="OFF")["content"] == []
        assert products.search(db, None, c["id"], None, None, "name", "asc", 0, 50, stock="OUT")["content"] == []
        db.conn.rollback()


def test_only_super_admin_manages_super_admins(pg, admin):
    from app import auth
    with pg.transaction() as db:
        auth.ensure_user(db, "plainadmin@test.local", "Admin12345", "Plain Admin", "ADMIN")
        a = db.one("SELECT id, email FROM users WHERE email = 'plainadmin@test.local'")
        plain = AuthUser(a["id"], a["email"], "ADMIN")
        with pytest.raises(ApiError) as e:
            auth.create_user(db, plain, "x1@test.local", "X", "Secret12345", "SUPER_ADMIN")
        assert e.value.status == 403
        with pytest.raises(ApiError):
            auth.update_user(db, plain, plain.id, None, "SUPER_ADMIN", None)  # no self-promotion
        with pytest.raises(ApiError):
            auth.update_user(db, plain, admin.id, None, "READ_ONLY", None)
        # a super admin can
        created = auth.create_user(db, admin, "x2@test.local", "X2", "Secret12345", "SUPER_ADMIN")
        assert created["role"] == "SUPER_ADMIN"
        db.conn.rollback()


def test_export_history_and_validation_fields(pg, admin):
    from app.routers import market
    with pg.transaction() as db:
        sqlio.record_export(db, "PRODUCTS", "sql", 3, admin, {})
        hist = market.export_history(_=admin, db=db)
        assert hist[0]["exportType"] == "PRODUCTS" and hist[0]["rowCount"] == 3
        with pytest.raises(ApiError) as e:
            categories.create(db, {"name": "", "nameAz": "x"}, admin)
        assert e.value.code == "VALIDATION_ERROR" and e.value.fields == {"name": "REQUIRED"}
        db.conn.rollback()
