"""/api/boycott - curated database, reviews, overrides and the restriction policy (ADMIN edits, MANAGER reads)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Response

from .. import boycott as svc
from ..db import Db, get_db
from ..schemas import BrandRequest, CheckRequest, ReviewDecision, SourceRequest, StatusRequest
from ..security import AuthUser, current_user, require_perm as P

router = APIRouter(prefix="/api/boycott", tags=["boycott"])


@router.get("/brands")
def brands(_: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return svc.list_brands(db)


@router.get("/brands/{brand_id}")
def brand(brand_id: int, _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return svc.get_brand(db, brand_id)


@router.post("/brands", status_code=201)
def create(r: BrandRequest, user: AuthUser = Depends(P("boycott.manage")), db: Db = Depends(get_db)):
    return svc.create_brand(db, r, user)


@router.put("/brands/{brand_id}")
def update(brand_id: int, r: BrandRequest, user: AuthUser = Depends(P("boycott.manage")), db: Db = Depends(get_db)):
    return svc.update_brand(db, brand_id, r, user)


@router.patch("/brands/{brand_id}/status")
def status(brand_id: int, r: StatusRequest, user: AuthUser = Depends(P("boycott.manage")), db: Db = Depends(get_db)):
    return svc.set_status(db, brand_id, r.status, user)


@router.delete("/brands/{brand_id}", status_code=204)
def delete(brand_id: int, user: AuthUser = Depends(P("boycott.manage")), db: Db = Depends(get_db)):
    svc.delete_brand(db, brand_id, user)
    return Response(status_code=204)


@router.get("/sources")
def sources(_: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return svc.list_sources(db)


@router.post("/sources", status_code=201)
def create_source(r: SourceRequest, user: AuthUser = Depends(P("boycott.manage")), db: Db = Depends(get_db)):
    return svc.create_source(db, r, user)


@router.get("/reviews")
def reviews(_: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return svc.pending_reviews(db)


@router.post("/reviews/{review_id}/decision", status_code=204)
def decide(review_id: int, r: ReviewDecision, user: AuthUser = Depends(P("boycott.manage")), db: Db = Depends(get_db)):
    svc.decide_review(db, review_id, r.confirm, user)
    return Response(status_code=204)


@router.delete("/overrides/{product_id}", status_code=204)
def clear_override(product_id: int, user: AuthUser = Depends(P("boycott.manage")), db: Db = Depends(get_db)):
    svc.clear_override(db, product_id, user)
    return Response(status_code=204)


@router.post("/check")
def check(r: CheckRequest, _: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    res = svc.preview(svc.build_matcher(db), r.brand, r.productName, r.barcode)
    m = res.match
    return {"status": res.status, "reason": res.reason, "boycottBrand": m.entry.name if m else None,
            "category": m.entry.category if m else None, "matchType": m.match_type if m else None,
            "confidence": m.confidence if m else None}


@router.post("/reevaluate")
def reevaluate(_: AuthUser = Depends(P("boycott.manage")), db: Db = Depends(get_db)):
    return svc.reevaluate_all(db)


@router.get("/feeds")
def feeds(_: AuthUser = Depends(P("catalog.read"))):
    return svc.feed_status()


@router.post("/feeds/refresh")
def refresh(user: AuthUser = Depends(P("boycott.manage")), db: Db = Depends(get_db)):
    return svc.refresh_feeds(db, user)


@router.get("/policy")
def policy(_: AuthUser = Depends(P("catalog.read")), db: Db = Depends(get_db)):
    return svc.policy(db)
