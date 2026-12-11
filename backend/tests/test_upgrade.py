"""Upgrade of an existing v2 database (V1-V4 + demo V1000-V1001 already applied) to v3: migrations, startup, login."""
from __future__ import annotations

import os
import shutil
import uuid
from pathlib import Path

import pytest

from .conftest import _admin_exec, _connect_factory

pytestmark = pytest.mark.skipif(not os.environ.get("TEST_PG"), reason="TEST_PG not set")
NEW = {"V5__freshmart_core.sql", "V6__market_ai_name.sql", "V1002__synthetic_batches.sql"}


def test_upgrade_from_v2_database(tmp_path):
    from app import auth, boycott, discounts, products
    from app import db as dbmod
    from app.config import settings
    from app.migrate import migrate
    src = Path(settings.migrations_dir)
    old = tmp_path / "db"
    for sub in ("migrations", "demo"):
        (old / sub).mkdir(parents=True)
        for f in (src / sub).glob("*.sql"):
            if f.name not in NEW:
                shutil.copy(f, old / sub / f.name)
    name = "marketai_up_" + uuid.uuid4().hex[:8]
    _admin_exec(_connect_factory("postgres")(), f"CREATE DATABASE {name}")
    prev_factory = dbmod._factory if hasattr(dbmod, "_factory") else None
    dbmod.set_connection_factory(_connect_factory(name))
    orig = settings.migrations_dir
    try:
        object.__setattr__(settings, "migrations_dir", str(old))
        migrate(include_demo=True)
        with dbmod.transaction() as db:  # an old v2 admin account
            db.exec("""INSERT INTO users (email, password_hash, full_name, role_id)
                       VALUES ('old@admin.local', %(h)s, 'Old Admin', (SELECT id FROM roles WHERE name = 'ADMIN'))""",
                    {"h": auth.hash_password("Admin12345")})
        object.__setattr__(settings, "migrations_dir", orig)
        assert set(migrate(include_demo=True)) == NEW
        with dbmod.transaction() as db:
            boycott.reevaluate_all(db)
            products.scan_alerts(db)
            discounts.run(db, "SCHEDULE")
            res = auth.login(db, "old@admin.local", "Admin12345")
            assert res["user"]["role"] == "SUPER_ADMIN" and "users.manage" in res["user"]["permissions"]
            assert db.val("SELECT count(*) FROM inventory_batches") > 0
    finally:
        object.__setattr__(settings, "migrations_dir", orig)
        if prev_factory is not None:
            dbmod.set_connection_factory(prev_factory)
