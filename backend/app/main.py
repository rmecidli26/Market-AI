"""Market AI - FastAPI application (REST API + ML forecasting in one Python service).

Run:  uvicorn app.main:app --host 0.0.0.0 --port 8000
"""
from __future__ import annotations

import asyncio
import contextlib
import datetime as dt
import logging
import threading

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from . import auth, boycott, context, discounts, errors, migrate, ml_service, products, recommendations, security
from .config import settings as env
from .core import request_ip
from .db import close_pool, transaction
from .routers import admin, auth as auth_r, boycott as boycott_r, insights, market, pricing, store

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s - %(message)s")
log = logging.getLogger("market-ai")


def startup() -> None:
    security._secret()  # fail fast when JWT_SECRET is missing or too short
    migrate.migrate()
    with transaction() as db:
        if env.demo_data:
            for email, pw, name, role in (
                    (env.demo_admin_email, env.demo_admin_password, "Demo Admin", "SUPER_ADMIN"),
                    (env.demo_manager_email, env.demo_manager_password, "Demo Manager", "INVENTORY_MANAGER"),
                    (env.demo_staff_email, env.demo_staff_password, "Demo Analyst", "ANALYST")):
                auth.ensure_user(db, email, pw, name, role)
        if env.bootstrap_admin_email:
            auth.ensure_user(db, env.bootstrap_admin_email, env.bootstrap_admin_password, "Administrator", "SUPER_ADMIN")
        if not db.val("SELECT count(*) FROM users"):
            log.warning("No users exist. Set BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD (or demo passwords) and restart.")
        log.info("Boycott evaluation: %s", boycott.reevaluate_all(db))
        products.scan_alerts(db)
        log.info("Discount engine: %s", {k: v for k, v in discounts.run(db, "SCHEDULE").items() if k != "results"})


def warm_up() -> None:
    """Background: train a first model when none exists, then create the first recommendations."""
    try:
        with transaction() as db:
            context.refresh_weather(db)
            context.refresh_traffic_from_pos(db)
            if env.auto_train_on_startup and ml_service.registry.active is None \
                    and db.val("SELECT count(*) FROM historical_sales"):
                log.info("Training first model: %s", ml_service.train_model(db).get("best_model"))
            if not db.val("SELECT count(*) FROM price_recommendations"):
                log.info("Initial recommendations: %s", recommendations.generate(db, None))
    except Exception:
        log.exception("Warm-up failed (the API keeps running; train from the UI)")


def daily_jobs() -> None:
    with transaction() as db:
        products.scan_alerts(db)
        discounts.run(db, "SCHEDULE")
        context.refresh_weather(db)
        context.refresh_traffic_from_pos(db)
        n = recommendations.cancel_invalid_pending(db)
        m = recommendations.evaluate_past_predictions(db)
        log.info("Daily jobs: %s invalid recommendations cancelled, %s predictions evaluated", n, m)


async def scheduler() -> None:
    while True:
        now = dt.datetime.now()
        nxt = now.replace(hour=env.alerts_hour, minute=0, second=0, microsecond=0)
        if nxt <= now:
            nxt += dt.timedelta(days=1)
        await asyncio.sleep((nxt - now).total_seconds())
        try:
            await asyncio.to_thread(daily_jobs)
        except Exception:
            log.exception("Daily jobs failed")


@contextlib.asynccontextmanager
async def lifespan(_: FastAPI):
    await asyncio.to_thread(startup)
    threading.Thread(target=warm_up, name="ml-warm-up", daemon=True).start()
    task = asyncio.create_task(scheduler())
    yield
    task.cancel()
    close_pool()


app = FastAPI(title="Market AI", version="3.0.0", lifespan=lifespan,
              description="AI supermarket inventory, boycott-aware pricing and demand forecasting")
app.add_middleware(CORSMiddleware, allow_origins=env.cors_origins, allow_credentials=False,
                   allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"], allow_headers=["Authorization", "Content-Type"])


@app.middleware("http")
async def context(request: Request, call_next):
    fwd = request.headers.get("x-forwarded-for")
    token = request_ip.set(fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else None))
    try:
        response = await call_next(request)
    finally:
        request_ip.reset(token)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    return response


errors.install(app)
for r in (market.cat, market.disc, market.inv, market.exp, market.rep, market.dash, market.sql,
          market.pbi, market.prods, market.misc, auth_r.router, auth_r.users, store.catalog, store.products, store.inventory, store.sales, store.files,
          boycott_r.router, pricing.recs, pricing.ml, pricing.comp, pricing.dash, admin.io, admin.notes, admin.settings,
          admin.audit_log, insights.wh, insights.st, insights.cx):
    app.include_router(r)


@app.get("/health")
def health():
    with transaction() as db:
        db.val("SELECT 1")
    return {"status": "UP", "model": (ml_service.registry.metadata() or {}).get("version")}
