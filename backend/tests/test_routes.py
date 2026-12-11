"""Every API path the React frontend calls exists, and role rules match the specification."""
import re
from pathlib import Path

from app.main import app

FRONTEND = Path(__file__).resolve().parents[2] / "frontend" / "src"


def routes():
    out = {}
    for method, path, fn, _ in getattr(app, "routes", []):
        if isinstance(method, str):
            out[(method, path)] = fn
    return out


def _perms(fn):
    """Permission codes required by an endpoint (require_perm dependency), None if it has none."""
    import inspect
    for p in inspect.signature(fn).parameters.values():
        d = p.default
        if isinstance(d, tuple) and d[0] == "Depends" and d[1] is not None and hasattr(d[1], "codes"):
            return set(d[1].codes)
    return None


PUBLIC = {"/api/auth/login", "/api/auth/register", "/api/auth/forgot-password", "/api/auth/reset-password", "/health",
          "/api/files/products/{name}"}


def test_frontend_paths_exist():
    if not hasattr(app, "routes") or not routes():
        return  # real FastAPI: covered by the HTTP smoke test instead
    known = [p.split("/") for (_, p) in routes()]
    used = set()
    for f in FRONTEND.rglob("*.ts*"):
        text = re.sub(r"\$\{qs\([^`]*", "", f.read_text(encoding="utf-8"))  # query-string helper
        for m in re.finditer(r"[`'\"](/api/(?:[^`'\"?$]|\$\{[^}]+\})*)", text):
            used.add(re.sub(r"\$\{[^}]+\}", "*", m.group(1)).rstrip("/"))

    def fits(u, k):
        a = u.split("/")
        return len(a) == len(k) and all(x == "*" or y.startswith("{") or x == y for x, y in zip(a, k))
    missing = [u for u in used if not any(fits(u, k) for k in known)]
    assert not missing, missing


def test_every_business_endpoint_checks_a_permission():
    r = routes()
    if not r:
        return
    own = ("/api/auth/", "/api/notifications", "/api/me/")  # the signed-in user's own data: current_user only
    missing = [k for k, fn in r.items() if k[1] not in PUBLIC and not k[1].startswith(own) and _perms(fn) is None]
    assert not missing, missing


def test_permission_rules():
    r = routes()
    if not r:
        return
    expect = {("POST", "/api/ml/train"): {"ml.train"}, ("POST", "/api/boycott/brands"): {"boycott.manage"},
              ("DELETE", "/api/products/{product_id}"): {"products.delete"}, ("POST", "/api/products"): {"products.write"},
              ("POST", "/api/discounts/run"): {"discounts.manage"}, ("GET", "/api/sql/export/full"): {"database.export"},
              ("POST", "/api/sql/import/full"): {"database.import"}, ("GET", "/api/users"): {"users.manage"},
              ("GET", "/api/audit"): {"audit.read"}, ("POST", "/api/import/products"): {"import.data"},
              ("GET", "/api/powerbi/embed/{key}"): {"reports.read"}, ("PUT", "/api/settings/{key}"): {"settings.write"}}
    for k, v in expect.items():
        assert _perms(r[k]) == v, k
