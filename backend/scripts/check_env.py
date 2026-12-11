"""Quick self-check for running without Docker: Python packages, .env values and the database connection.

Usage (from backend/):  python -m scripts.check_env
"""
import importlib
import sys

OK, BAD = "  [OK] ", "  [!!] "


def main() -> int:
    problems = 0
    print(f"Python {sys.version.split()[0]}")
    if sys.version_info < (3, 11):
        print(BAD + "Python 3.11 or newer is required"); problems += 1
    for mod in ("fastapi", "uvicorn", "multipart", "psycopg", "psycopg_pool", "jwt", "pandas", "sklearn", "openpyxl"):
        try:
            importlib.import_module(mod); print(OK + mod)
        except ImportError:
            print(BAD + f"{mod} missing -> pip install -r requirements.txt"); problems += 1
    try:
        importlib.import_module("xgboost"); print(OK + "xgboost")
    except ImportError:
        print("  [--] xgboost not installed (optional: HistGradientBoosting is used instead)")
    from app.config import settings as s
    if len(s.jwt_secret) < 32 or "CHANGE_ME" in s.jwt_secret:
        print(BAD + "JWT_SECRET must be a random string of at least 32 characters"); problems += 1
    else:
        print(OK + "JWT_SECRET")
    try:
        import psycopg
        with psycopg.connect(s.dsn, connect_timeout=5) as c:
            print(OK + f"PostgreSQL {c.execute('SHOW server_version').fetchone()[0]} at {s.db_host}:{s.db_port}/{s.db_name}")
    except Exception as exc:  # noqa: BLE001
        print(BAD + f"Cannot connect to PostgreSQL: {exc}"); problems += 1
    print("Everything looks fine." if not problems else f"{problems} problem(s) found.")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
