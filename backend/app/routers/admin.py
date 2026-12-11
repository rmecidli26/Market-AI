"""/api/import, /api/export, /api/notifications, /api/settings, /api/audit"""
from __future__ import annotations

import datetime as dt
from typing import Literal, Optional

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile

from .. import core, excel
from .. import importexport as ie
from ..db import Db, get_db
from ..errors import ApiError
from ..products import page_of
from ..schemas import SettingUpdate
from ..security import AuthUser, current_user, require_perm as P
from .deps import xlsx

io = APIRouter(prefix="/api", tags=["import-export"])
notes = APIRouter(prefix="/api/notifications", tags=["notifications"])
settings = APIRouter(prefix="/api/settings", tags=["settings"])
audit_log = APIRouter(prefix="/api/audit", tags=["audit"])


def _read(file: UploadFile) -> bytes:
    return file.file.read(excel.MAX_FILE_BYTES + 1)


@io.post("/import/products")
def import_products(file: UploadFile = File(...), commit: bool = False, user: AuthUser = Depends(P("import.data")),
                          db: Db = Depends(get_db)):
    return ie.import_products(db, file.filename, _read(file), commit, user)


@io.post("/import/competitor-prices")
def import_competitors(file: UploadFile = File(...), commit: bool = False, user: AuthUser = Depends(P("import.data")),
                             db: Db = Depends(get_db)):
    return ie.import_competitors(db, file.filename, _read(file), commit, user)


@io.post("/import/sales")
def import_sales(file: UploadFile = File(...), commit: bool = False, user: AuthUser = Depends(P("import.data")),
                 db: Db = Depends(get_db)):
    return ie.import_sales(db, file.filename, _read(file), commit, user)


@io.post("/import/context")
def import_context(file: UploadFile = File(...), commit: bool = False, user: AuthUser = Depends(P("import.data")),
                   db: Db = Depends(get_db)):
    return ie.import_context(db, file.filename, _read(file), commit, user)


@io.get("/import/jobs")
def jobs(_: AuthUser = Depends(P("import.data")), db: Db = Depends(get_db)):
    return ie.jobs(db)


@io.get("/import/templates/{kind}")
def template(kind: Literal["products", "competitors", "sales", "context"], format: Literal["xlsx", "csv"] = "xlsx",
             _: AuthUser = Depends(P("catalog.read"))):
    if kind in ("sales", "context") or format == "csv":
        body = TEMPLATES_CSV[kind]
        return Response(("\ufeff" + body).encode("utf-8"), media_type="text/csv",
                        headers={"Content-Disposition": f'attachment; filename="market-ai-{kind}-template.csv"'})
    if kind == "products":
        return xlsx(excel.product_template(), "market-ai-products-template.xlsx")
    return xlsx(excel.competitor_template(), "market-ai-competitor-prices-template.xlsx")


TEMPLATES_CSV = {
    "products": "name,brand,category,barcode,quantity,cost_price,original_price,expiration_date,supplier,unit,package_size\n"
                "Pasteurized Milk 1L,Kənd Süd,Dairy,4760000000011,48,1.30,2.00,2026-12-05,Kənd Süd MMC,L,1\n",
    "competitors": "retailer,product name,brand,barcode,price,currency,package size,unit,source url,checked at\n",
    "sales": "date,barcode,product,quantity,unit_price,original_price,unit_cost\n"
             "2026-11-20,4760000000011,Pasteurized Milk 1L,14,2.00,2.00,1.30\n",
    "context": "date,hour,temp_c,precip_mm,customers\n2026-11-20,,12.5,0,1350\n2026-11-20,18,,,182\n",
}


@io.get("/export/{kind}")
def export(kind: Literal["inventory", "sales", "predictions", "boycott"], lang: Literal["en", "az"] = "en",
           from_: Optional[dt.date] = Query(None, alias="from"), to: Optional[dt.date] = None,
           _: AuthUser = Depends(P("export.data")), db: Db = Depends(get_db)):
    content = ie.export(db, kind, lang, from_, to)
    return xlsx(content, f"market-ai-{kind}-{dt.date.today().isoformat()}.xlsx")


@notes.get("")
def notifications(unreadOnly: bool = False, limit: int = 50, user: AuthUser = Depends(current_user), db: Db = Depends(get_db)):
    return core.list_notifications(db, user, unreadOnly, max(1, min(limit, 200)))


@notes.get("/unread-count")
def unread(user: AuthUser = Depends(current_user), db: Db = Depends(get_db)):
    return {"count": core.unread_count(db, user)}


@notes.post("/read-all", status_code=204)
def read_all(user: AuthUser = Depends(current_user), db: Db = Depends(get_db)):
    core.mark_read(db, user)
    return Response(status_code=204)


@notes.post("/{notification_id}/read", status_code=204)
def read_one(notification_id: int, user: AuthUser = Depends(current_user), db: Db = Depends(get_db)):
    core.mark_read(db, user, notification_id)
    return Response(status_code=204)


@settings.get("")
def list_settings(_: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return core.list_settings(db)


@settings.put("/{key}")
def put_setting(key: str, r: SettingUpdate, user: AuthUser = Depends(P("settings.write")), db: Db = Depends(get_db)):
    return core.update_setting(db, key, r.value, user)


@audit_log.get("")
def audit(page: int = 0, size: int = 50, _: AuthUser = Depends(P("audit.read")), db: Db = Depends(get_db)):
    page, size = max(page, 0), max(1, min(size, 200))
    rows = db.all("""SELECT id, user_email AS "userEmail", action, entity_type AS "entityType", entity_id AS "entityId",
                            details, ip_address AS "ipAddress", created_at AS "createdAt"
                     FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT %(l)s OFFSET %(o)s""",
                  {"l": size, "o": page * size})
    return page_of(rows, page, size, db.val("SELECT count(*) FROM audit_logs"))
