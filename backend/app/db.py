"""Thin database layer over psycopg 3.

Every query uses bound parameters (``%(name)s``) - SQL is never built from user input.
Services receive a :class:`Db` bound to one connection/transaction.
"""
from __future__ import annotations

import contextlib
import logging
from typing import Any, Callable, Iterator

from .config import settings

log = logging.getLogger(__name__)


class Db:
    """Helper around a DB-API style connection whose cursors return dict rows."""

    def __init__(self, conn):
        self.conn = conn

    def _run(self, sql: str, params: dict | None):
        return self.conn.execute(sql, params if params else None)

    def all(self, sql: str, params: dict | None = None) -> list[dict[str, Any]]:
        return list(self._run(sql, params).fetchall())

    def one(self, sql: str, params: dict | None = None) -> dict[str, Any] | None:
        return self._run(sql, params).fetchone()

    def val(self, sql: str, params: dict | None = None) -> Any:
        row = self.one(sql, params)
        return None if row is None else next(iter(row.values()))

    def exec(self, sql: str, params: dict | None = None) -> int:
        return self._run(sql, params).rowcount

    def script(self, sql: str) -> None:
        """Run a multi-statement script (no parameters) - used by the migration runner."""
        self.conn.execute(sql)


# ---------------------------------------------------------------- connection factory
_pool = None
_factory: Callable[[], contextlib.AbstractContextManager] | None = None


def _psycopg_factory():
    global _pool
    if _pool is None:
        from psycopg.rows import dict_row
        from psycopg_pool import ConnectionPool

        _pool = ConnectionPool(settings.dsn, min_size=1, max_size=10, kwargs={"row_factory": dict_row}, open=True)
    return _pool.connection()  # commits on success, rolls back on exception


def set_connection_factory(fn: Callable[[], contextlib.AbstractContextManager] | None) -> None:
    """Tests replace the connection source; production uses the psycopg pool."""
    global _factory
    _factory = fn


@contextlib.contextmanager
def transaction() -> Iterator[Db]:
    cm = (_factory or _psycopg_factory)()
    with cm as conn:
        yield Db(conn)


def get_db() -> Iterator[Db]:
    """FastAPI dependency: one transaction per request (rolled back on any error)."""
    with transaction() as db:
        yield db


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None
