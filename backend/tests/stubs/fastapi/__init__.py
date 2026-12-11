"""Minimal stand-in for FastAPI, used ONLY when the real package is not installed (offline CI sandbox).
It records routes so tests can check paths, methods and role dependencies; it does not serve HTTP."""
from starlette.requests import Request  # noqa: F401
from starlette.responses import Response  # noqa: F401


class _Param:
    def __init__(self, default=None, *a, alias=None, **k):
        self.default, self.alias = default, alias


def Depends(fn=None):  # noqa: N802
    return ("Depends", fn)


def Body(default=None, **k):  # noqa: N802
    return _Param(default)


def Form(default=None, **k):  # noqa: N802
    return _Param(default)


def File(default=None, **k):  # noqa: N802
    return _Param(default)


def Query(default=None, alias=None, **k):  # noqa: N802
    return _Param(default, alias=alias)


class UploadFile:
    filename: str | None = None


class APIRouter:
    def __init__(self, prefix="", tags=None):
        self.prefix, self.routes = prefix, []

    def _add(self, method, path, kw):
        def deco(fn):
            self.routes.append((method, self.prefix + path, fn, kw))
            return fn
        return deco

    def get(self, path, **kw): return self._add("GET", path, kw)
    def post(self, path, **kw): return self._add("POST", path, kw)
    def put(self, path, **kw): return self._add("PUT", path, kw)
    def patch(self, path, **kw): return self._add("PATCH", path, kw)
    def delete(self, path, **kw): return self._add("DELETE", path, kw)


class FastAPI(APIRouter):
    def __init__(self, **kw):
        super().__init__()
        self.handlers, self.middleware_ = {}, []

    def include_router(self, r):
        self.routes.extend(r.routes)

    def add_middleware(self, *a, **k):
        self.middleware_.append(a)

    def middleware(self, kind):
        return lambda fn: fn

    def exception_handler(self, exc):
        def deco(fn):
            self.handlers[exc] = fn
            return fn
        return deco
