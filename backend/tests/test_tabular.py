"""CSV / SQL upload parsing (SQL is parsed, never executed) and the new pricing rules."""
from decimal import Decimal

import pytest

from app.context import slot_schedule
from app.pricing import Constraints, discount_grid, pricing_block
from app.tabular import TableError, read_table


def test_csv_semicolon_and_utf8():
    h, rows = read_table("a.csv", "ad;miqdar;maya dəyəri\nSüd;12;1,30\n\n".encode("utf-8-sig"))
    assert h == ["ad", "miqdar", "maya dəyəri"] and rows == [("Süd", "12", "1,30")]


def test_sql_insert_parsed_not_executed():
    sql = """-- dump
    SET client_encoding = 'UTF8';
    INSERT INTO public.products (name, barcode, quantity, cost_price, note) VALUES
      ('Ayran 0.5L', '4760000000028', 30, 0.45, NULL), ('O''Neil chips', '4760000000035', 5, 1.2e0, 'x');
    INSERT INTO products (name, barcode, quantity, cost_price, note) VALUES ('Kefir', '4760000000042', 7, 1, DATE '2026-12-01');"""
    h, rows = read_table("dump.sql", sql.encode())
    assert h == ["name", "barcode", "quantity", "cost_price", "note"]
    assert rows[1][0] == "O'Neil chips" and rows[0][4] is None and rows[2][4] == "2026-12-01" and len(rows) == 3


@pytest.mark.parametrize("sql,code", [
    ("DROP TABLE products;", "SQL_ONLY_INSERT"),
    ("INSERT INTO products VALUES ('a');", "SQL_NEED_COLUMNS"),
    ("INSERT INTO products (name) SELECT name FROM users;", "SQL_ONLY_VALUES"),
    ("INSERT INTO products (name) VALUES (lower('A'));", "SQL_ONLY_LITERALS"),
    ("INSERT INTO products (name, x) VALUES ('a');", "SQL_COLUMN_COUNT"),
])
def test_sql_rejects_everything_else(sql, code):
    with pytest.raises(TableError) as e:
        read_table("x.sql", sql.encode())
    assert str(e.value) == code


def test_unsupported_file():
    with pytest.raises(TableError):
        read_table("x.pdf", b"%PDF")


def test_floor_is_one_qepik_above_cost():
    # cost 5 AZN, regular price 7 AZN: no discount may push the price to 5.00 or below
    c = Constraints(Decimal("7.00"), Decimal("5.00"), None, 0, 5, 50, 5, 0.25, Decimal("0.01"))
    assert c.floor_price() == Decimal("5.01")
    grid = discount_grid(c)
    assert max(grid) == 25 and all(Decimal("7.00") * Decimal(str(1 - d / 100)) >= Decimal("5.01") for d in grid)


def test_boycott_list_blocks_discount_even_when_not_restricted():
    import datetime as dt
    t = dt.date(2026, 11, 27)
    assert pricing_block(t, t + dt.timedelta(3), "FLAGGED", True, True, 10) == "BOYCOTT_RESTRICTED"


def test_slot_schedule_quiet_slots_get_more_discount_never_below_floor():
    slots = [(8, 12), (12, 16), (16, 20), (20, 23)]
    out = slot_schedule(20, Decimal("7.00"), Decimal("5.01"), slots, [0.15, 0.30, 0.40, 0.15], 5, 50, 5)
    by = {x["slot"]: x for x in out}
    assert by["08:00-12:00"]["discountPct"] > by["16:00-20:00"]["discountPct"]
    assert all(x["price"] >= Decimal("5.01") for x in out)
    assert slot_schedule(0, Decimal("7"), Decimal("5.01"), slots, [None] * 4, 5, 50, 5) == []
