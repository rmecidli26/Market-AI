"""Business errors with stable codes; the frontend translates the code."""
from __future__ import annotations

import datetime as dt
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger(__name__)


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, fields: dict | None = None):
        super().__init__(message)
        self.status, self.code, self.message, self.fields = status, code, message, fields

    @staticmethod
    def not_found(what: str) -> "ApiError":
        return ApiError(404, "NOT_FOUND", f"{what} not found")

    @staticmethod
    def bad(code: str, message: str, fields: dict | list | None = None) -> "ApiError":
        if isinstance(fields, list):  # [{"field": "name", "code": "REQUIRED"}] -> {"name": "REQUIRED"}
            fields = {f["field"]: f["code"] for f in fields}
        return ApiError(400, code, message, fields)

    @staticmethod
    def conflict(code: str, message: str) -> "ApiError":
        return ApiError(409, code, message)

    @staticmethod
    def forbidden(message: str = "You do not have permission for this action") -> "ApiError":
        return ApiError(403, "FORBIDDEN", message)


def body(status: int, code: str, message: str, fields: dict | None = None) -> JSONResponse:
    return JSONResponse(status_code=status, content={
        "timestamp": dt.datetime.now(dt.timezone.utc).isoformat(), "status": status, "code": code,
        "message": message, "fields": fields})


def install(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api(_: Request, e: ApiError):
        return body(e.status, e.code, e.message, e.fields)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, e: RequestValidationError):
        fields = {}
        for err in e.errors():
            loc = [str(x) for x in err.get("loc", []) if x not in ("body", "query", "path")]
            fields.setdefault(".".join(loc) or "request", err.get("msg", "invalid"))
        return body(400, "VALIDATION_ERROR", "Invalid input", fields)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, e: StarletteHTTPException):
        code = {401: "UNAUTHORIZED", 403: "FORBIDDEN", 404: "NOT_FOUND", 405: "METHOD_NOT_ALLOWED",
                413: "FILE_TOO_LARGE"}.get(e.status_code, "BAD_REQUEST")
        return body(e.status_code, code, str(e.detail))

    @app.exception_handler(Exception)
    async def _other(_: Request, e: Exception):
        state = getattr(e, "sqlstate", None)
        if state and state.startswith("23"):  # integrity constraint violation
            log.warning("Integrity violation: %s", e)
            return body(409, "DATA_CONFLICT", "The change conflicts with existing data")
        if state or type(e).__module__.startswith(("psycopg", "psycopg_pool")):
            log.exception("Database error")
            _notify_database_error(e)
            return body(503, "DATABASE_ERROR", "The database is not available right now")
        log.exception("Unhandled error")
        return body(500, "INTERNAL_ERROR", "Unexpected server error")


def _notify_database_error(e: Exception) -> None:
    """Best effort: record a DATABASE_ERROR notification for administrators (once per hour). If the database itself is
    down this cannot be stored - the API answer (503 DATABASE_ERROR) and the server log still report it."""
    import time
    try:
        from .core import notify
        from .db import transaction
        with transaction() as db:
            notify(db, "DATABASE_ERROR", "CRITICAL", "ADMIN", None, "Database error", "Verilənlər bazası xətası",
                   type(e).__name__, type(e).__name__, f"DB:{int(time.time() // 3600)}")
    except Exception:  # noqa: BLE001 - the database is unreachable; nothing more to do
        log.warning("Could not store the DATABASE_ERROR notification")
