"""Password hashing (scrypt), JWT issuing/validation and role-based access dependencies."""
from __future__ import annotations

import base64
import datetime as dt
import hashlib
import hmac
import secrets
from dataclasses import dataclass

import jwt
from fastapi import Depends, Request

from .config import settings
from .db import Db, get_db
from .errors import ApiError

ROLES = ("ADMIN", "MANAGER", "STAFF")

# --------------------------------------------------------------- passwords
_N, _R, _P = 2 ** 14, 8, 1


def hash_password(password: str) -> str:
    """scrypt (memory-hard KDF from the standard library) with a random 16-byte salt."""
    salt = secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P, dklen=32)
    enc = lambda b: base64.b64encode(b).decode().rstrip("=")  # noqa: E731
    return f"scrypt${_N}${_R}${_P}${enc(salt)}${enc(key)}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt, key = stored.split("$")
        if algo != "scrypt":
            return False
        dec = lambda s: base64.b64decode(s + "=" * (-len(s) % 4))  # noqa: E731
        test = hashlib.scrypt(password.encode(), salt=dec(salt), n=int(n), r=int(r), p=int(p), dklen=len(dec(key)))
        return hmac.compare_digest(test, dec(key))
    except (ValueError, TypeError):
        return False


DUMMY_HASH = hash_password(secrets.token_hex(8))  # equalises timing for unknown e-mails


def validate_password(pw: str | None) -> None:
    if (pw is None or not 8 <= len(pw) <= 128 or not any(c.isalpha() for c in pw)
            or not any(c.isdigit() for c in pw)):
        raise ApiError.bad("WEAK_PASSWORD", "Password must be 8-128 characters and contain a letter and a digit")


# --------------------------------------------------------------- JWT
def _secret() -> str:
    if len(settings.jwt_secret) < 32:
        raise RuntimeError("JWT_SECRET must be set and at least 32 characters long")
    return settings.jwt_secret


def issue_token(user: dict) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    return jwt.encode({
        "sub": str(user["id"]), "email": user["email"], "role": user["role"], "ver": user["token_version"],
        "iss": "market-ai", "iat": now, "exp": now + dt.timedelta(minutes=settings.jwt_expiration_minutes),
    }, _secret(), algorithm="HS256")


def parse_token(token: str) -> tuple[int, int] | None:
    try:
        c = jwt.decode(token, _secret(), algorithms=["HS256"], issuer="market-ai")
        return int(c["sub"]), int(c.get("ver", -1))
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


# --------------------------------------------------------------- current user
@dataclass(frozen=True)
class AuthUser:
    id: int
    email: str
    role: str


def current_user(request: Request, db: Db = Depends(get_db)) -> AuthUser:
    header = request.headers.get("authorization", "")
    parsed = parse_token(header[7:]) if header.startswith("Bearer ") else None
    if parsed:
        row = db.one("""SELECT u.id, u.email, u.enabled, u.token_version, r.name AS role
                        FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = %(id)s""", {"id": parsed[0]})
        # token_version must match: logout / password reset / role change revoke old tokens
        if row and row["enabled"] and row["token_version"] == parsed[1]:
            user = AuthUser(row["id"], row["email"], row["role"])
            request.state.user = user
            return user
    raise ApiError(401, "UNAUTHORIZED", "Authentication required")


def require(*roles: str):
    """Dependency factory: ``Depends(require("ADMIN", "MANAGER"))``."""

    def dep(user: AuthUser = Depends(current_user)) -> AuthUser:
        if user.role not in roles:
            raise ApiError.forbidden("Insufficient permissions")
        return user

    return dep


_PERM_CACHE: dict[str, tuple[float, frozenset]] = {}


def permissions_of(db: Db, role: str) -> frozenset:
    """Permission codes of a role (role_permissions table), cached for 60 s."""
    import time
    hit = _PERM_CACHE.get(role)
    if hit and time.monotonic() - hit[0] < 60:
        return hit[1]
    perms = frozenset(r["permission_code"] for r in db.all(
        """SELECT rp.permission_code FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.name = %(r)s""",
        {"r": role}))
    _PERM_CACHE[role] = (time.monotonic(), perms)
    return perms


def require_perm(*codes: str):
    """Dependency factory: the user's role must hold ALL listed permission codes (checked on the server)."""

    def dep(user: AuthUser = Depends(current_user), db: Db = Depends(get_db)) -> AuthUser:
        perms = permissions_of(db, user.role)
        if not set(codes) <= perms:
            raise ApiError.forbidden("Insufficient permissions")
        return user

    dep.codes = codes  # read by the route tests
    return dep


def has_perm(db: Db, user: AuthUser, code: str) -> bool:
    return code in permissions_of(db, user.role)


READ = require_perm("catalog.read")
# Admin, Manager and Staff have the SAME business functions (products, warehouse, imports, pricing,
# statistics, boycott database, settings). Only user accounts and the audit log stay with the admin.
ANY_ROLE = READ
ADMIN_ONLY = require_perm("users.manage")
ADMIN = MANAGERS = STAFF_EDIT = ANY_ROLE  # old names, kept so every business endpoint is open to all three roles
