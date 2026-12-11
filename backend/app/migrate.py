"""Applies the versioned SQL migrations in /database (Flyway-style file names V<n>__name.sql).

Each file runs once, in version order, inside its own transaction, and is recorded with a
checksum in ``schema_migrations``. A changed checksum of an applied file stops startup.
"""
from __future__ import annotations

import hashlib
import logging
import re
from pathlib import Path

from .config import settings
from .db import transaction

log = logging.getLogger(__name__)
_NAME = re.compile(r"^V(\d+)__(.+)\.sql$")


class MigrationError(RuntimeError):
    pass


def discover(include_demo: bool) -> list[tuple[int, Path]]:
    root = Path(settings.migrations_dir)
    dirs = [root / "migrations"] + ([root / "demo"] if include_demo else [])
    found = []
    for d in dirs:
        for f in d.glob("V*__*.sql"):
            m = _NAME.match(f.name)
            if m:
                found.append((int(m.group(1)), f))
    found.sort(key=lambda x: x[0])
    versions = [v for v, _ in found]
    if len(versions) != len(set(versions)):
        raise MigrationError("Duplicate migration versions")
    return found


def migrate(include_demo: bool | None = None) -> list[str]:
    include_demo = settings.demo_data if include_demo is None else include_demo
    with transaction() as db:
        db.exec("""CREATE TABLE IF NOT EXISTS schema_migrations (
                     version INTEGER PRIMARY KEY, filename VARCHAR(255) NOT NULL,
                     checksum CHAR(64) NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())""")
        applied = {r["version"]: r for r in db.all("SELECT version, filename, checksum FROM schema_migrations")}
    done = []
    for version, path in discover(include_demo):
        sql = path.read_text(encoding="utf-8")
        checksum = hashlib.sha256(sql.encode()).hexdigest()
        if version in applied:
            if applied[version]["checksum"].strip() != checksum:
                raise MigrationError(f"{path.name} was modified after it was applied")
            continue
        log.info("Applying migration %s", path.name)
        with transaction() as db:
            db.script(sql)
            db.exec("INSERT INTO schema_migrations (version, filename, checksum) VALUES (%(v)s, %(f)s, %(c)s)",
                    {"v": version, "f": path.name, "c": checksum})
        done.append(path.name)
    return done
