"""Environment-based configuration. No credentials are stored in source code."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path


def _bool(name: str, default: bool) -> bool:
    v = os.getenv(name)
    return default if v is None or v == "" else v.strip().lower() in ("1", "true", "yes", "on")


def _list(name: str, default: str) -> list[str]:
    return [x.strip() for x in os.getenv(name, default).split(",") if x.strip()]


BASE_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BASE_DIR.parent


def _load_dotenv() -> None:
    """Reads KEY=VALUE lines from .env (project root or backend/) for runs without Docker.
    Real environment variables always win; the file itself is never committed."""
    for path in (REPO_DIR / ".env", BASE_DIR / ".env"):
        if not path.is_file():
            continue
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            os.environ.setdefault(key.strip(), value)


if os.getenv("MARKETAI_SKIP_DOTENV") != "1":
    _load_dotenv()


@dataclass(frozen=True)
class Settings:
    db_host: str = os.getenv("POSTGRES_HOST", "localhost")
    db_port: int = int(os.getenv("POSTGRES_PORT", "5432"))
    db_name: str = os.getenv("POSTGRES_DB", "marketai")
    db_user: str = os.getenv("POSTGRES_USER", "marketai")
    db_password: str = os.getenv("POSTGRES_PASSWORD", "")

    jwt_secret: str = os.getenv("JWT_SECRET", "")
    jwt_expiration_minutes: int = int(os.getenv("JWT_EXPIRATION_MINUTES", "480"))

    cors_origins: list[str] = field(default_factory=lambda: _list("CORS_ALLOWED_ORIGINS", "http://localhost:3000,http://localhost:5173"))
    frontend_url: str = os.getenv("FRONTEND_URL", "http://localhost:3000")
    registration_enabled: bool = _bool("REGISTRATION_ENABLED", True)
    expose_reset_token: bool = _bool("EXPOSE_RESET_TOKEN", False)

    smtp_host: str = os.getenv("SMTP_HOST", "")
    smtp_port: int = int(os.getenv("SMTP_PORT", "587"))
    smtp_username: str = os.getenv("SMTP_USERNAME", "")
    smtp_password: str = os.getenv("SMTP_PASSWORD", "")
    smtp_starttls: bool = _bool("SMTP_STARTTLS", True)
    mail_from: str = os.getenv("MAIL_FROM", "no-reply@market-ai.local")

    demo_data: bool = _bool("MARKETAI_DEMO_DATA", False)
    demo_admin_email: str = os.getenv("DEMO_ADMIN_EMAIL", "admin@market-ai.local")
    demo_admin_password: str = os.getenv("DEMO_ADMIN_PASSWORD", "")
    demo_manager_email: str = os.getenv("DEMO_MANAGER_EMAIL", "manager@market-ai.local")
    demo_manager_password: str = os.getenv("DEMO_MANAGER_PASSWORD", "")
    demo_staff_email: str = os.getenv("DEMO_STAFF_EMAIL", "staff@market-ai.local")
    demo_staff_password: str = os.getenv("DEMO_STAFF_PASSWORD", "")
    bootstrap_admin_email: str = os.getenv("BOOTSTRAP_ADMIN_EMAIL", "")
    bootstrap_admin_password: str = os.getenv("BOOTSTRAP_ADMIN_PASSWORD", "")

    auto_train_on_startup: bool = _bool("ML_AUTO_TRAIN_ON_STARTUP", True)
    model_dir: str = os.getenv("ML_MODEL_DIR", str(BASE_DIR / "models"))
    uploads_dir: str = os.getenv("UPLOADS_DIR", str(BASE_DIR / "uploads"))
    migrations_dir: str = os.getenv("MIGRATIONS_DIR", str(REPO_DIR / "database"))
    alerts_hour: int = int(os.getenv("ALERTS_HOUR", "6"))

    boycott_feed_url: str = os.getenv("BOYCOTT_FEED_URL", "")
    boycott_feed_token: str = os.getenv("BOYCOTT_FEED_TOKEN", "")
    competitor_feeds: str = os.getenv("COMPETITOR_FEEDS", "")
    # Power BI Embedded (service principal, "app owns data"). Secrets stay on the server only.
    powerbi_tenant_id: str = os.getenv("POWERBI_TENANT_ID", "")
    powerbi_client_id: str = os.getenv("POWERBI_CLIENT_ID", "")
    powerbi_client_secret: str = os.getenv("POWERBI_CLIENT_SECRET", "")
    powerbi_workspace_id: str = os.getenv("POWERBI_WORKSPACE_ID", "")
    # key=reportId pairs, e.g. "executive=1f..,inventory=2a..,expiration=..,discount=..,boycott=..,sales=.."
    powerbi_reports: str = os.getenv("POWERBI_REPORTS", "")
    powerbi_rls_role: str = os.getenv("POWERBI_RLS_ROLE", "")
    powerbi_authority: str = os.getenv("POWERBI_AUTHORITY", "https://login.microsoftonline.com")
    powerbi_api: str = os.getenv("POWERBI_API", "https://api.powerbi.com/v1.0/myorg")

    @property
    def dsn(self) -> str:
        def q(v) -> str:
            return "'" + str(v).replace("\\", "\\\\").replace("'", "\\'") + "'"
        return (f"host={q(self.db_host)} port={self.db_port} dbname={q(self.db_name)} "
                f"user={q(self.db_user)} password={q(self.db_password)}")


settings = Settings()
