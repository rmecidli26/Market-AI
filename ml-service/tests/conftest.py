import datetime as dt
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

FIXTURE = Path(__file__).parent / "fixtures_demo_history.csv"


@pytest.fixture(scope="session")
def demo_history() -> pd.DataFrame:
    """Synthetic demo history exported from the Flyway demo migration (NOT real sales data)."""
    return pd.read_csv(FIXTURE)


def make_history(days=120, base=15.0, elasticity=1.8, seed=1, start=None):
    """Small synthetic generator with a known price elasticity, for deterministic tests."""
    rng = np.random.default_rng(seed)
    start = start or dt.date.today() - dt.timedelta(days=days)
    rows = []
    for i in range(days):
        d = start + dt.timedelta(days=i)
        disc = [0, 0, 0, 10, 20, 30][i % 6] if i % 3 == 0 else 0
        mu = base * (1 - disc / 100) ** (-elasticity) * (1.2 if d.weekday() >= 5 else 1.0)
        rows.append({"product_id": 1, "sale_date": d.isoformat(), "quantity_sold": int(rng.poisson(mu)),
                     "avg_selling_price": round(2.0 * (1 - disc / 100), 2), "original_price": 2.0,
                     "discount_pct": disc, "days_to_expiry": 7 - i % 7, "category": "Dairy"})
    return pd.DataFrame(rows)


@pytest.fixture
def small_history():
    return make_history()
