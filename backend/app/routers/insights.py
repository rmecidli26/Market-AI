"""/api/warehouse, /api/stats, /api/context - warehouse overview, BI statistics + exports, store context."""
from __future__ import annotations

import datetime as dt
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query, Response

from .. import context, stats, warehouse
from ..db import Db, get_db
from ..security import AuthUser, current_user, require_perm as P
from .deps import xlsx

wh = APIRouter(prefix="/api/warehouse", tags=["warehouse"])
st = APIRouter(prefix="/api/stats", tags=["statistics"])
cx = APIRouter(prefix="/api/context", tags=["context"])


@wh.get("")
def overview(filter: Literal["all", "sold", "unsold"] = "all", from_: Optional[dt.date] = Query(None, alias="from"),
             to: Optional[dt.date] = None, q: Optional[str] = None, showBoycott: bool = True,
             _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return warehouse.overview(db, filter, from_, to, q, showBoycott)


@st.get("/facts")
def facts(from_: Optional[dt.date] = Query(None, alias="from"), to: Optional[dt.date] = None,
          _: AuthUser = Depends(P("reports.read")), db: Db = Depends(get_db)):
    return stats.facts(db, from_, to)


@st.get("/export")
def export(format: Literal["csv", "xlsx"] = "xlsx", lang: Literal["az", "en"] = "az",
           from_: Optional[dt.date] = Query(None, alias="from"), to: Optional[dt.date] = None,
           _: AuthUser = Depends(P("export.data")), db: Db = Depends(get_db)):
    stamp = dt.date.today().isoformat()
    if format == "csv":
        return Response(stats.export_csv(db, from_, to), media_type="text/csv",
                        headers={"Content-Disposition": f'attachment; filename="market-ai-sales-{stamp}.csv"'})
    return xlsx(stats.export_xlsx(db, from_, to, lang), f"market-ai-statistics-{stamp}.xlsx")


@st.get("/powerbi")
def powerbi(_: AuthUser = Depends(P("export.data"))):
    return Response(stats.powerbi_pbids(), media_type="application/json",
                    headers={"Content-Disposition": 'attachment; filename="market-ai.pbids"'})


@cx.post("/weather/refresh")
def weather(_: AuthUser = Depends(P("settings.write")), db: Db = Depends(get_db)):
    return context.refresh_weather(db)


@cx.get("/forecast")
def forecast(days: int = 7, _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    days = max(1, min(days, 16))
    return context.forecast_context(db, dt.date.today(), days)
