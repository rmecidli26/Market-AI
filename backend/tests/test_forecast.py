import datetime as dt

import pytest

from app.ml.forecast import ProductInput, evaluate_scenarios, forecast, horizon_for, sold_and_unsold
from app.ml.models import train


def _history(df, pid):
    h = df[df.product_id == pid]
    return [{"date": r.sale_date, "quantity": r.quantity_sold, "price": r.avg_selling_price,
             "discount_pct": r.discount_pct} for r in h.itertuples()]


@pytest.fixture(scope="module")
def trained(demo_history):
    return train(demo_history, synthetic=True)


def _milk(demo_history):
    # the demo milk product has the highest full-price mean among 7-day dairy items (~14/day)
    dairy = demo_history[(demo_history.category == "Dairy") & (demo_history.discount_pct == 0)]
    pid = dairy.groupby("product_id")["quantity_sold"].mean().idxmax()
    return ProductInput(int(pid), "Dairy", 100, 2.0, 2.0, 1.3, 3, _history(demo_history, pid), 1.8)


def test_horizon():
    assert horizon_for(3) == 3
    assert horizon_for(0) == 1
    assert horizon_for(-1) == 0
    assert horizon_for(None) == 30


def test_sold_unsold_math():
    sold, unsold, p = sold_and_unsold(45, 0, 100)
    assert (sold, unsold, p) == (45, 55, 1.0)
    sold, unsold, p = sold_and_unsold(200, 10, 100)
    assert sold == pytest.approx(100, abs=0.01) and p < 0.01
    assert sold_and_unsold(10, 3, 0) == (0, 0, 0)


def test_milk_example_from_spec(demo_history, trained):
    """100 L milk, 3 days left, ~15/day history -> roughly 45 sold, ~55 at risk."""
    f = forecast(_milk(demo_history), trained, discount_pct=0)
    assert f.method.startswith("ML_")
    assert 30 <= f.expected_sold <= 60
    assert f.expected_unsold == pytest.approx(100 - f.expected_sold)
    assert f.prob_unsold > 0.9


def test_scenarios_monotone_and_complete(demo_history, trained):
    rows = evaluate_scenarios(_milk(demo_history), trained, [30, 0, 10, 20])
    assert [r["discount_pct"] for r in rows] == [0, 10, 20, 30]
    demand = [r["expected_demand"] for r in rows]
    assert demand == sorted(demand)  # more discount never predicts less demand
    assert rows[1]["price"] == 1.80
    for r in rows:
        assert r["expected_sales"] + r["expected_unsold"] == pytest.approx(100, abs=0.01)
        assert r["expected_profit"] == pytest.approx(r["expected_revenue"] - 1.3 * 100, abs=0.01)


def test_baseline_used_without_model(demo_history):
    f = forecast(_milk(demo_history), None, discount_pct=0)
    assert f.method == "BASELINE_MOVING_AVERAGE"
    assert "needs at least" in f.explanation


def test_no_history_predicts_zero():
    f = forecast(ProductInput(9, "Dairy", 10, 2, 2, 1, 5, []), None)
    assert f.expected_demand == 0 and f.expected_unsold == 10


def test_expired_product_has_no_sales():
    f = forecast(ProductInput(9, "Dairy", 10, 2, 2, 1, -2, []), None)
    assert f.method == "EXPIRED" and f.expected_sold == 0


def test_competitor_cheaper_reduces_demand(demo_history, trained):
    p = _milk(demo_history)
    base = forecast(p, trained, discount_pct=0).expected_demand
    p.competitor_unit_price = 1.5
    assert forecast(p, trained, discount_pct=0).expected_demand < base
