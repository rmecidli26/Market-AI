"""Registration, login (with lockout), logout, password reset and user administration."""
from __future__ import annotations

import datetime as dt
import hashlib
import logging
import secrets
import smtplib
from email.message import EmailMessage

from .config import settings as env
from .core import audit
from .db import Db
from .errors import ApiError
from .security import DUMMY_HASH, AuthUser, has_perm, hash_password, issue_token, validate_password, verify_password

log = logging.getLogger(__name__)
MAX_FAILED = 5
LOCK = dt.timedelta(minutes=15)
RESET_TTL = dt.timedelta(minutes=30)

USER_SELECT = """SELECT u.*, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id"""


def view(u: dict) -> dict:
    return {"id": u["id"], "email": u["email"], "fullName": u["full_name"], "role": u["role"],
            "preferredLanguage": u["preferred_language"], "enabled": u["enabled"], "lastLoginAt": u["last_login_at"],
            "createdAt": u["created_at"], "preferences": {**DEFAULT_PREFS, **(_prefs(u.get("preferences")))}}


DEFAULT_PREFS = {"theme": "system", "palette": "matcha", "showBoycott": True, "highlightBoycott": True,
                 "compactTables": False, "currency": "AZN"}
PREF_RULES = {"theme": ("light", "dark", "system"), "palette": ("matcha", "ocean", "sand", "classic"),
              "showBoycott": (True, False), "highlightBoycott": (True, False), "compactTables": (True, False),
              "currency": ("AZN",)}


def _prefs(v) -> dict:
    if isinstance(v, str):
        import json
        try:
            v = json.loads(v)
        except ValueError:
            v = {}
    return v if isinstance(v, dict) else {}


def set_preferences(db: Db, user: AuthUser, prefs: dict) -> dict:
    import json
    clean = {}
    for k, v in (prefs or {}).items():
        if k not in PREF_RULES or v not in PREF_RULES[k]:
            raise ApiError.bad("INVALID_PREFERENCE", f"Invalid value for {k}")
        clean[k] = v
    cur = _prefs(db.val("SELECT preferences FROM users WHERE id = %(id)s", {"id": user.id}))
    db.exec("UPDATE users SET preferences = %(p)s::jsonb WHERE id = %(id)s",
            {"p": json.dumps({**cur, **clean}), "id": user.id})
    return me(db, user)


def _user(db: Db, where: str, params: dict) -> dict | None:
    return db.one(USER_SELECT + " WHERE " + where, params)


def sha256(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def login(db: Db, email: str, password: str) -> dict:
    u = _user(db, "lower(u.email) = lower(%(e)s)", {"e": email.strip()})
    now = dt.datetime.now(dt.timezone.utc)
    if u is None:
        verify_password(password, DUMMY_HASH)  # same work as a real check: no account enumeration by timing
        raise ApiError(401, "BAD_CREDENTIALS", "Invalid email or password")
    if u["locked_until"] and u["locked_until"] > now:
        raise ApiError(429, "ACCOUNT_LOCKED", "Too many failed attempts. Try again later.")
    if not verify_password(password, u["password_hash"]):
        failed = u["failed_logins"] + 1
        locked = now + LOCK if failed >= MAX_FAILED else None
        db.exec("UPDATE users SET failed_logins = %(f)s, locked_until = %(l)s WHERE id = %(id)s",
                {"f": 0 if locked else failed, "l": locked, "id": u["id"]})
        audit(db, None, "LOGIN_FAILED", "USER", u["id"], {}, user_id=u["id"], email=u["email"])
        db.conn.commit() if hasattr(db.conn, "commit") else None  # keep the counter although we raise
        raise ApiError(401, "BAD_CREDENTIALS", "Invalid email or password")
    if not u["enabled"]:
        raise ApiError(403, "ACCOUNT_DISABLED", "This account is disabled")
    db.exec("UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = now() WHERE id = %(id)s", {"id": u["id"]})
    audit(db, None, "LOGIN", "USER", u["id"], {}, user_id=u["id"], email=u["email"])
    u = _user(db, "u.id = %(id)s", {"id": u["id"]})
    from .security import permissions_of
    return {"token": issue_token(u), "expiresIn": env.jwt_expiration_minutes * 60,
            "user": {**view(u), "permissions": sorted(permissions_of(db, u["role"]))}}


def register(db: Db, email: str, full_name: str, password: str, language: str | None) -> dict:
    if not env.registration_enabled:
        raise ApiError(403, "REGISTRATION_DISABLED", "Self registration is disabled")
    validate_password(password)
    e = email.strip().lower()
    if db.val("SELECT id FROM users WHERE lower(email) = %(e)s", {"e": e}):
        raise ApiError.conflict("EMAIL_TAKEN", "An account with this e-mail already exists")
    # self-registered accounts always get the least-privileged role; an admin can promote them
    uid = db.val("""INSERT INTO users (email, password_hash, full_name, role_id, preferred_language)
                    VALUES (%(e)s, %(h)s, %(n)s, (SELECT id FROM roles WHERE name = 'READ_ONLY'), %(l)s) RETURNING id""",
                 {"e": e, "h": hash_password(password), "n": full_name.strip(), "l": "az" if language == "az" else "en"})
    audit(db, None, "REGISTERED", "USER", uid, {"role": "READ_ONLY"}, user_id=uid, email=e)
    return view(_user(db, "u.id = %(id)s", {"id": uid}))


def logout(db: Db, user: AuthUser) -> None:
    db.exec("UPDATE users SET token_version = token_version + 1 WHERE id = %(id)s", {"id": user.id})  # revokes all tokens
    audit(db, user, "LOGOUT", "USER", user.id)


def _send_reset(email: str, token: str) -> None:
    link = f"{env.frontend_url}/reset-password?token={token}"
    if not env.smtp_host:
        log.warning("SMTP not configured - password reset link for %s: %s", email, link)
        return
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = env.mail_from, email, "Market AI password reset / Şifrənin bərpası"
    msg.set_content(f"Open this link within 30 minutes to set a new password:\n{link}\n\n"
                    f"Yeni şifrə təyin etmək üçün bu linki 30 dəqiqə ərzində açın:\n{link}\n\n"
                    "If you did not request this, ignore this e-mail.")
    with smtplib.SMTP(env.smtp_host, env.smtp_port, timeout=20) as s:
        if env.smtp_starttls:
            s.starttls()
        if env.smtp_username:
            s.login(env.smtp_username, env.smtp_password)
        s.send_message(msg)


def forgot_password(db: Db, email: str) -> str | None:
    """Always succeeds (no account enumeration). Returns the raw token only when EXPOSE_RESET_TOKEN=true."""
    u = _user(db, "lower(u.email) = lower(%(e)s)", {"e": email.strip()})
    if u is None or not u["enabled"]:
        return None
    db.exec("UPDATE password_reset_tokens SET used_at = now() WHERE user_id = %(u)s AND used_at IS NULL", {"u": u["id"]})
    token = secrets.token_urlsafe(32)
    db.exec("INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (%(u)s, %(h)s, %(x)s)",
            {"u": u["id"], "h": sha256(token), "x": dt.datetime.now(dt.timezone.utc) + RESET_TTL})
    try:
        _send_reset(u["email"], token)
    except Exception as exc:
        log.error("Could not send reset e-mail: %s", exc)
    audit(db, None, "PASSWORD_RESET_REQUESTED", "USER", u["id"], {}, user_id=u["id"], email=u["email"])
    return token if env.expose_reset_token else None


def reset_password(db: Db, token: str, new_password: str) -> None:
    validate_password(new_password)
    t = db.one("""SELECT * FROM password_reset_tokens WHERE token_hash = %(h)s AND used_at IS NULL AND expires_at > now()""",
               {"h": sha256(token)})
    if t is None:
        raise ApiError.bad("INVALID_RESET_TOKEN", "Reset link is invalid or expired")
    db.exec("""UPDATE users SET password_hash = %(h)s, token_version = token_version + 1, failed_logins = 0,
               locked_until = NULL, updated_at = now() WHERE id = %(id)s""", {"h": hash_password(new_password), "id": t["user_id"]})
    db.exec("UPDATE password_reset_tokens SET used_at = now() WHERE id = %(id)s", {"id": t["id"]})
    audit(db, None, "PASSWORD_RESET", "USER", t["user_id"], {}, user_id=t["user_id"])


def change_password(db: Db, user: AuthUser, current: str, new: str) -> None:
    u = _user(db, "u.id = %(id)s", {"id": user.id})
    if not verify_password(current, u["password_hash"]):
        raise ApiError(401, "BAD_CREDENTIALS", "Invalid email or password")
    validate_password(new)
    db.exec("UPDATE users SET password_hash = %(h)s, token_version = token_version + 1 WHERE id = %(id)s",
            {"h": hash_password(new), "id": user.id})
    audit(db, user, "PASSWORD_CHANGED", "USER", user.id)


def me(db: Db, user: AuthUser) -> dict:
    from .security import permissions_of
    return {**view(_user(db, "u.id = %(id)s", {"id": user.id})), "permissions": sorted(permissions_of(db, user.role))}


def set_language(db: Db, user: AuthUser, lang: str) -> dict:
    db.exec("UPDATE users SET preferred_language = %(l)s WHERE id = %(id)s", {"l": lang, "id": user.id})
    return me(db, user)


# ------------------------------------------------------------------ administration
def list_users(db: Db) -> list[dict]:
    return [view(u) for u in db.all(USER_SELECT + " ORDER BY u.created_at DESC")]


def _admins(db: Db) -> int:
    # accounts that can still manage users (SUPER_ADMIN / ADMIN)
    return db.val("""SELECT count(*) FROM users u JOIN roles r ON r.id = u.role_id JOIN role_permissions rp ON rp.role_id = r.id
                     WHERE rp.permission_code = 'users.manage' AND u.enabled""")


def _guard_super_admin(db: Db, actor: AuthUser | None, *roles: str | None) -> None:
    """Only a holder of security.manage (Super Admin) may grant the Super Admin role or change a Super Admin."""
    if actor is not None and "SUPER_ADMIN" in roles and not has_perm(db, actor, "security.manage"):
        raise ApiError.forbidden("Only a Super Admin can grant or change the Super Admin role")


def create_user(db: Db, actor: AuthUser | None, email: str, full_name: str, password: str, role: str) -> dict:
    _guard_super_admin(db, actor, role)
    validate_password(password)
    e = email.strip().lower()
    if db.val("SELECT id FROM users WHERE lower(email) = %(e)s", {"e": e}):
        raise ApiError.conflict("EMAIL_TAKEN", "E-mail already in use")
    uid = db.val("""INSERT INTO users (email, password_hash, full_name, role_id)
                    VALUES (%(e)s, %(h)s, %(n)s, (SELECT id FROM roles WHERE name = %(r)s)) RETURNING id""",
                 {"e": e, "h": hash_password(password), "n": full_name.strip(), "r": role})
    audit(db, actor, "USER_CREATED", "USER", uid, {"email": e, "role": role})
    return view(_user(db, "u.id = %(id)s", {"id": uid}))


def update_user(db: Db, actor: AuthUser, user_id: int, full_name: str | None, role: str | None, enabled: bool | None) -> dict:
    u = _user(db, "u.id = %(id)s", {"id": user_id})
    if u is None:
        raise ApiError.not_found("User")
    _guard_super_admin(db, actor, u["role"], role)
    managers = ("SUPER_ADMIN", "ADMIN")
    demoting = u["role"] in managers and ((role and role not in managers) or enabled is False)
    if demoting and _admins(db) <= 1:
        raise ApiError.conflict("LAST_ADMIN", "At least one active administrator is required")
    if user_id == actor.id and enabled is False:
        raise ApiError.conflict("CANNOT_DISABLE_SELF", "You cannot disable your own account")
    revoke = (role is not None and role != u["role"]) or (enabled is not None and enabled != u["enabled"])
    db.exec("""UPDATE users SET full_name = COALESCE(%(n)s, full_name),
               role_id = COALESCE((SELECT id FROM roles WHERE name = %(r)s), role_id),
               enabled = COALESCE(%(en)s, enabled), token_version = token_version + %(rev)s, updated_at = now()
               WHERE id = %(id)s""",
            {"n": full_name.strip() if full_name and full_name.strip() else None, "r": role, "en": enabled,
             "rev": 1 if revoke else 0, "id": user_id})
    u = _user(db, "u.id = %(id)s", {"id": user_id})
    audit(db, actor, "USER_UPDATED", "USER", user_id, {"role": u["role"], "enabled": u["enabled"]})
    return view(u)


def delete_user(db: Db, actor: AuthUser, user_id: int) -> None:
    if user_id == actor.id:
        raise ApiError.conflict("CANNOT_DELETE_SELF", "You cannot delete yourself")
    u = _user(db, "u.id = %(id)s", {"id": user_id})
    if u is None:
        raise ApiError.not_found("User")
    _guard_super_admin(db, actor, u["role"])
    if u["role"] in ("SUPER_ADMIN", "ADMIN") and _admins(db) <= 1:
        raise ApiError.conflict("LAST_ADMIN", "At least one administrator is required")
    db.exec("DELETE FROM users WHERE id = %(id)s", {"id": user_id})
    audit(db, actor, "USER_DELETED", "USER", user_id, {"email": u["email"]})


def ensure_user(db: Db, email: str, password: str, name: str, role: str) -> bool:
    """Creates a startup account (demo / bootstrap admin) when it does not exist yet."""
    if not email or db.val("SELECT id FROM users WHERE lower(email) = lower(%(e)s)", {"e": email}):
        return False
    if not password or len(password) < 8:
        log.warning("User %s not created: set a password of at least 8 characters in the environment", email)
        return False
    create_user(db, None, email, name, password, role)
    log.info("Created %s account %s", role, email)
    return True
