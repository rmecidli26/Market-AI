"""Power BI Embedded - "embed for your customers" (app owns data) with a service principal.

Flow (Microsoft's documented approach):
1. The backend gets an Azure AD access token with the client-credentials grant
   (scope https://analysis.windows.net/powerbi/api/.default).
2. It reads the report's embedUrl + datasetId from the Power BI REST API.
3. It calls GenerateToken for that report/dataset (optionally with an RLS identity).
4. The browser receives ONLY {reportId, embedUrl, embed token, expiry} and renders with powerbi-client.
The client secret never leaves the server. Without configuration the status endpoint says exactly what is missing.
"""
from __future__ import annotations

import json
import logging
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from .config import settings as env
from .core import notify
from .db import Db
from .errors import ApiError
from .security import AuthUser

log = logging.getLogger(__name__)
REPORT_KEYS = ["executive", "inventory", "expiration", "discount", "boycott", "sales"]
REQUIRED = {"POWERBI_TENANT_ID": "powerbi_tenant_id", "POWERBI_CLIENT_ID": "powerbi_client_id",
            "POWERBI_CLIENT_SECRET": "powerbi_client_secret", "POWERBI_WORKSPACE_ID": "powerbi_workspace_id",
            "POWERBI_REPORTS": "powerbi_reports"}
_lock = threading.Lock()
_aad: dict = {"token": None, "exp": 0.0}


def reports() -> dict[str, str]:
    out = {}
    for part in (env.powerbi_reports or "").split(","):
        if "=" in part:
            k, v = part.split("=", 1)
            if k.strip() and v.strip():
                out[k.strip().lower()] = v.strip()
    return out


def status() -> dict:
    missing = [k for k, attr in REQUIRED.items() if not getattr(env, attr)]
    reps = reports()
    return {"configured": not missing, "missing": missing, "workspaceId": env.powerbi_workspace_id or None,
            "reports": [{"key": k, "configured": k in reps} for k in REPORT_KEYS] +
                       [{"key": k, "configured": True} for k in reps if k not in REPORT_KEYS],
            "rowLevelSecurity": bool(env.powerbi_rls_role), "mode": "service-principal (app owns data)"}


def _http(method: str, url: str, headers: dict, body: bytes | None = None) -> dict:
    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:  # noqa: S310 - fixed Microsoft hosts from configuration
            raw = r.read().decode() or "{}"
            return json.loads(raw)
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode(errors="replace")[:500]
        raise ApiError(502, "POWERBI_ERROR", f"Power BI returned {exc.code}: {detail}") from exc
    except (urllib.error.URLError, TimeoutError) as exc:
        raise ApiError(502, "POWERBI_UNREACHABLE", f"Power BI could not be reached: {exc}") from exc


def aad_token() -> str:
    with _lock:
        if _aad["token"] and _aad["exp"] - 300 > time.time():
            return _aad["token"]
        body = urllib.parse.urlencode({"grant_type": "client_credentials", "client_id": env.powerbi_client_id,
                                       "client_secret": env.powerbi_client_secret,
                                       "scope": "https://analysis.windows.net/powerbi/api/.default"}).encode()
        data = _http("POST", f"{env.powerbi_authority}/{env.powerbi_tenant_id}/oauth2/v2.0/token",
                     {"Content-Type": "application/x-www-form-urlencoded"}, body)
        _aad.update(token=data["access_token"], exp=time.time() + int(data.get("expires_in", 3600)))
        return _aad["token"]


def _api(method: str, path: str, payload: dict | None = None) -> dict:
    return _http(method, env.powerbi_api + path, {"Authorization": f"Bearer {aad_token()}", "Content-Type": "application/json"},
                 json.dumps(payload).encode() if payload is not None else None)


def embed(db: Db, key: str, user: AuthUser) -> dict:
    st = status()
    if not st["configured"]:
        raise ApiError(503, "POWERBI_NOT_CONFIGURED", "Power BI is not configured: " + ", ".join(st["missing"]))
    report_id = reports().get(key.lower())
    if not report_id:
        raise ApiError.not_found("Power BI report")
    ws = env.powerbi_workspace_id
    try:
        rep = _api("GET", f"/groups/{ws}/reports/{report_id}")
        req = {"reports": [{"id": report_id}], "datasets": [{"id": rep["datasetId"]}], "targetWorkspaces": [{"id": ws}]}
        if env.powerbi_rls_role:  # row-level security: the dataset filters by the signed-in user's e-mail
            req["identities"] = [{"username": user.email, "roles": [env.powerbi_rls_role], "datasets": [rep["datasetId"]]}]
        tok = _api("POST", "/GenerateToken", req)
    except ApiError as exc:
        notify(db, "POWERBI_ERROR", "WARNING", None, None, "Power BI connection problem", "Power BI bağlantı problemi",
               exc.message[:300], exc.message[:300], f"PBI:{key}:{int(time.time() // 3600)}")
        raise
    return {"key": key, "reportId": report_id, "reportName": rep.get("name"), "embedUrl": rep["embedUrl"],
            "datasetId": rep["datasetId"], "accessToken": tok["token"], "tokenId": tok.get("tokenId"),
            "expiration": tok["expiration"], "tokenType": "Embed"}


def refresh_dataset(db: Db, key: str, user: AuthUser) -> dict:
    report = embed(db, key, user)
    _api("POST", f"/groups/{env.powerbi_workspace_id}/datasets/{report['datasetId']}/refreshes", {"notifyOption": "NoNotification"})
    return {"requested": True, "datasetId": report["datasetId"]}
