"""Test setup.

* If FastAPI / psycopg are not installed (offline sandbox), a tiny FastAPI stand-in is put on the path so modules import.
* Database tests need a disposable PostgreSQL. Set TEST_PG (``host:port:user`` or a unix-socket dir ``/tmp/pg:5433:postgres``).
  A fresh database is created, all migrations + the synthetic demo data are applied, and it is dropped afterwards.
"""
from __future__ import annotations

import importlib.util
import os
import sys
import uuid
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import datetime as dt

HERE = Path(__file__).parent
if importlib.util.find_spec("fastapi") is None:
    sys.path.insert(0, str(HERE / "stubs"))

os.environ.setdefault("JWT_SECRET", "test-secret-that-is-long-enough-for-hs256-0123456789")
os.environ.setdefault("ML_MODEL_DIR", str(HERE / ".models"))
os.environ.setdefault("UPLOADS_DIR", str(HERE / ".uploads"))


def _connect_factory(dbname: str):
    spec = os.environ.get("TEST_PG", "")
    host, port, user = (spec.split(":") + ["", "", ""])[:3]
    if importlib.util.find_spec("psycopg") is not None and not host.startswith("/"):
        import psycopg
        from psycopg.rows import dict_row
        return lambda: psycopg.connect(host=host, port=int(port or 5432), user=user or "postgres", dbname=dbname,
                                       password=os.environ.get("TEST_PG_PASSWORD", ""), row_factory=dict_row)
    from . import pgwire
    return lambda: pgwire.Connection(host, int(port or 5432), user or "postgres", dbname)


@pytest.fixture(scope="session")
def pg():
    if not os.environ.get("TEST_PG"):
        pytest.skip("TEST_PG not set - database tests skipped")
    from app import db as dbmod
    from app.migrate import migrate

    name = "marketai_test_" + uuid.uuid4().hex[:8]
    admin = _connect_factory("postgres")()
    if not hasattr(admin, "execute_autocommit"):
        admin.autocommit = True
    _admin_exec(admin, f"CREATE DATABASE {name}")
    dbmod.set_connection_factory(_connect_factory(name))
    migrate(include_demo=True)
    yield dbmod
    dbmod.set_connection_factory(None)
    _admin_exec(admin, f"DROP DATABASE {name} WITH (FORCE)")


def _admin_exec(conn, sql):
    if hasattr(conn, "execute_autocommit"):
        conn.execute_autocommit(sql)
    else:
        conn.execute(sql)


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
