"""Pure business rules: pricing optimiser + guard, boycott matcher, password hashing and tokens."""
import datetime as dt
from decimal import Decimal as D

from app.boycott_matcher import Entry, Facts, Matcher, Policy
from app.pricing import Constraints, Scenario, choose, discount_grid, pricing_block
from app.security import hash_password, issue_token, parse_token, verify_password


def s(d, price, sold, unsold, rev):
    r = D(rev)
    return Scenario(d, D(price), sold, unsold, 1 if unsold > 0 else 0, r, r - D("130.00"))


MILK = [s(0, "2.00", 40.6, 59.4, "81.22"), s(10, "1.80", 48.2, 51.8, "86.71"), s(20, "1.60", 59.5, 40.5, "95.17"),
        s(30, "1.40", 65.2, 34.8, "91.21"), s(40, "1.20", 90, 10, "108.00")]  # 40% is below the cost floor


def c(lo, hi, min_price=None):
    return Constraints(D("2.00"), D("1.30"), min_price, 0, lo, hi, 5, 0.25)


def test_best_feasible_respects_cost_floor():
    d = choose(MILK, c(5, 50))
    assert d.chosen.discount_pct == 20 and d.chosen.price >= D("1.30") and d.baseline.discount_pct == 0


def test_manager_limits():
    assert choose(MILK, c(5, 15)).chosen.discount_pct == 10
    assert choose(MILK, c(25, 50)).chosen.discount_pct == 30


def test_grid_and_min_price():
    assert discount_grid(c(5, 50)) == [0, 5, 10, 15, 20, 25, 30, 35]
    assert c(5, 50, D("1.70")).floor_price() == D("1.70")
    assert discount_grid(c(5, 50, D("1.70"))) == [0, 5, 10, 15]


def test_ties_keep_smaller_discount():
    flat = [s(0, "2.00", 50, 0, "100.00"), s(10, "1.80", 50, 0, "90.00")]
    assert choose(flat, c(5, 50)).chosen.discount_pct == 0


def test_guard():
    t = dt.date(2026, 11, 24)
    assert pricing_block(t, t - dt.timedelta(1), "CLEAR", True, True, 10) == "EXPIRED"
    assert pricing_block(t, t + dt.timedelta(2), "RESTRICTED", True, True, 10) == "BOYCOTT_RESTRICTED"
    assert pricing_block(t, t + dt.timedelta(2), "UNDER_REVIEW", True, True, 10) == "BOYCOTT_UNDER_REVIEW"
    assert pricing_block(t, t + dt.timedelta(2), "UNDER_REVIEW", False, True, 10) is None
    assert pricing_block(t, t, "CLEAR", True, True, 10) is None  # expires today: still sellable
    assert pricing_block(t, t + dt.timedelta(2), "CLEAR", True, True, 0) == "NO_STOCK"


POLICY = Policy(frozenset({"BDS_PRIORITY", "COMMUNITY_REPORTED"}))
ENTRIES = [
    Entry(1, "Coca-Cola", "COMMUNITY_REPORTED", "VERIFIED", aliases=("Coca Cola", "Coke"),
          relationships={"Fanta": "OWNED_BRAND", "The Coca-Cola Company": "PARENT"}),
    Entry(2, "PepsiCo", "COMMUNITY_REPORTED", "PENDING_REVIEW", relationships={"Lay's": "OWNED_BRAND"}),
    Entry(3, "Eti", "UNVERIFIED", "REJECTED"),
    Entry(4, "Ahava", "BDS_PRIORITY", "VERIFIED", barcode_prefixes=("7290",)),
    Entry(5, "Brandx", "PRESSURE_TARGET", "VERIFIED"),
]
M = Matcher(ENTRIES, POLICY)


def status(**kw):
    return M.evaluate(Facts(**kw)).status


def test_matcher():
    assert status(brand="Coke") == "RESTRICTED"
    assert status(brand="COCA COLA") == "RESTRICTED"
    assert status(brand="Fanta") == "RESTRICTED"            # owned brand inherits
    assert status(brand="Lay's") == "UNDER_REVIEW"          # entry itself still pending review
    assert status(brand="Eti") == "CLEAR"                   # rejected entries never match
    assert status(barcode="7290012345678") == "RESTRICTED"  # verified GS1 prefix
    assert status(brand="Brandx") == "FLAGGED"              # category not restricted by policy
    assert status(brand="Cocacolla") in ("UNDER_REVIEW", "CLEAR")  # fuzzy never restricts automatically
    assert status(brand="Local Dairy", product_name="Fresh milk") == "CLEAR"


def test_passwords_and_tokens():
    h = hash_password("Secret123")
    assert h.startswith("scrypt$") and verify_password("Secret123", h) and not verify_password("secret123", h)
    tok = issue_token({"id": 7, "email": "a@b.c", "role": "ADMIN", "token_version": 3})
    assert parse_token(tok) == (7, 3)
    assert parse_token(tok[:-2] + "xx") is None
