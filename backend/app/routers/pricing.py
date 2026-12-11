"""/api/recommendations, /api/ml, /api/competitors, /api/dashboard"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Response

from .. import competitors, dashboard, ml_service
from .. import recommendations as svc
from ..db import Db, get_db
from ..schemas import DecisionRequest
from ..security import AuthUser, current_user, require_perm as P

recs = APIRouter(prefix="/api/recommendations", tags=["recommendations"])
ml = APIRouter(prefix="/api/ml", tags=["ml"])
comp = APIRouter(prefix="/api/competitors", tags=["competitors"])
dash = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@recs.get("")
def list_recs(status: str = "PENDING", _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return svc.list_recs(db, status)


@recs.post("/generate")
def generate(user: AuthUser = Depends(P("discounts.manage")), db: Db = Depends(get_db)):
    return svc.generate(db, user)


@recs.post("/{rec_id}/approve")
def approve(rec_id: int, r: DecisionRequest | None = None, user: AuthUser = Depends(P("discounts.manage")), db: Db = Depends(get_db)):
    return svc.approve(db, rec_id, None, r.note if r else None, user)


@recs.post("/{rec_id}/modify")
def modify(rec_id: int, r: DecisionRequest, user: AuthUser = Depends(P("discounts.manage")), db: Db = Depends(get_db)):
    from ..errors import ApiError
    if r.discountPct is None:
        raise ApiError.bad("VALIDATION_ERROR", "discountPct is required")
    return svc.approve(db, rec_id, r.discountPct, r.note, user)


@recs.post("/{rec_id}/reject")
def reject(rec_id: int, r: DecisionRequest | None = None, user: AuthUser = Depends(P("discounts.manage")), db: Db = Depends(get_db)):
    return svc.reject(db, rec_id, r.note if r else None, user)


@recs.get("/accuracy")
def accuracy(_: AuthUser = Depends(P("reports.read")), db: Db = Depends(get_db)):
    return svc.accuracy(db)


@recs.post("/products/{product_id}/reset-price", status_code=204)
def reset_price(product_id: int, user: AuthUser = Depends(P("discounts.manage")), db: Db = Depends(get_db)):
    svc.reset_price(db, product_id, user)
    return Response(status_code=204)


@ml.get("/model")
def model(_: AuthUser = Depends(P("reports.read")), db: Db = Depends(get_db)):
    return ml_service.model_info(db)


@ml.post("/train")
def train(_: AuthUser = Depends(P("ml.train")), db: Db = Depends(get_db)):
    return ml_service.train_model(db)


@ml.get("/runs")
def runs(_: AuthUser = Depends(P("reports.read")), db: Db = Depends(get_db)):
    return ml_service.model_info(db)["runs"]


@comp.get("/prices")
def prices(page: int = 0, size: int = 50, _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return competitors.list_prices(db, page, size)


@comp.delete("/prices/{price_id}", status_code=204)
def delete_price(price_id: int, user: AuthUser = Depends(P("products.write")), db: Db = Depends(get_db)):
    competitors.delete(db, price_id, user)
    return Response(status_code=204)


@comp.get("/providers")
def providers(_: AuthUser = Depends(P("catalog.read"))):
    return competitors.provider_status()


@comp.post("/sync")
def sync(user: AuthUser = Depends(P("products.write")), db: Db = Depends(get_db)):
    return competitors.sync(db, user)


@dash.get("")
def overview(_: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return dashboard.dashboard(db)


@dash.get("/analytics")
def analytics(months: int = 12, _: AuthUser = Depends(P("reports.read")), db: Db = Depends(get_db)):
    return dashboard.analytics(db, months)


@dash.get("/at-risk")
def at_risk(limit: int = 20, _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return dashboard.at_risk(db, max(1, min(limit, 200)))
