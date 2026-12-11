"""Model training, registry and per-product forecasting (in-process; formerly a separate service)."""
from __future__ import annotations

import datetime as dt
import json
import logging
import threading

import pandas as pd

from .config import settings as env
from . import context
from .db import Db
from .ml.forecast import ProductInput, evaluate_scenarios, forecast
from .ml.models import HAS_XGBOOST, InsufficientDataError, ModelRegistry, train

log = logging.getLogger(__name__)
registry = ModelRegistry(env.model_dir)
_train_lock = threading.Lock()
HISTORY_DAYS = 180

HISTORY_SQL = """SELECT h.product_id, h.sale_date, h.quantity_sold, h.avg_selling_price, h.original_price,
                        h.discount_pct, h.days_to_expiry, c.name AS category, h.is_synthetic
                 FROM historical_sales h JOIN products p ON p.id = h.product_id JOIN categories c ON c.id = p.category_id
                 ORDER BY h.product_id, h.sale_date"""


def train_model(db: Db) -> dict:
    """Train on all recorded history, keep the best model by test RMSE, record the run."""
    with _train_lock:
        rows = db.all(HISTORY_SQL)
        raw = pd.DataFrame(rows, columns=["product_id", "sale_date", "quantity_sold", "avg_selling_price", "original_price",
                                          "discount_pct", "days_to_expiry", "category", "is_synthetic"])
        for col in ("quantity_sold", "avg_selling_price", "original_price", "discount_pct"):
            raw[col] = pd.to_numeric(raw[col], errors="coerce").astype(float)
        # weather + customer traffic of each day (missing days -> neutral values inside the feature builder)
        ctx = context.context_frame(db)
        if len(raw) and len(ctx):
            raw["sale_date"] = pd.to_datetime(raw["sale_date"])
            raw = raw.merge(ctx, on="sale_date", how="left")
        synthetic = bool(len(raw)) and bool(raw["is_synthetic"].all())
        try:
            model = train(raw, synthetic=synthetic)
        except InsufficientDataError as exc:
            return {"trained": False, "reason": str(exc), "rows": len(raw)}
        registry.save(model)
        db.exec("UPDATE ml_model_runs SET is_active = FALSE WHERE is_active")
        m = model.metrics
        db.exec("""INSERT INTO ml_model_runs (model_version, best_model, train_rows, test_rows, mae, rmse, mape, metrics_json,
                     data_note, is_active) VALUES (%(v)s, %(b)s, %(tr)s, %(te)s, %(mae)s, %(rmse)s, %(mape)s, %(j)s, %(n)s, TRUE)""",
                {"v": model.version, "b": model.name, "tr": model.train_rows, "te": model.test_rows, "mae": m["mae"],
                 "rmse": m["rmse"], "mape": m["mape"], "j": json.dumps(model.all_metrics), "n": model.data_note})
        return {"trained": True, "version": model.version, "best_model": model.name, "metrics": model.metrics,
                "all_metrics": model.all_metrics, "train_rows": model.train_rows, "test_rows": model.test_rows,
                "data_note": model.data_note, "synthetic": synthetic}


def model_info(db: Db) -> dict:
    meta = registry.metadata()
    runs = db.all("""SELECT id, model_version AS "modelVersion", best_model AS "bestModel", trained_at AS "trainedAt",
                            train_rows AS "trainRows", test_rows AS "testRows", mae, rmse, mape, data_note AS "dataNote",
                            is_active AS active FROM ml_model_runs ORDER BY trained_at DESC""")
    return {"reachable": True, "service": {"trained": meta is not None, **(meta or {}), "xgboost_available": HAS_XGBOOST},
            "runs": runs}


def product_input(db: Db, p: dict, competitor_price=None, ref: dt.date | None = None,
                  ctx: dict | None = None) -> ProductInput:
    """p needs: id, category_name, stock, original_price, current_price, cost_price, expiration_date, default_elasticity."""
    ref = ref or dt.date.today()
    hist = db.all("""SELECT sale_date, quantity_sold, avg_selling_price, discount_pct FROM historical_sales
                     WHERE product_id = %(p)s AND sale_date >= %(f)s ORDER BY sale_date""",
                  {"p": p["id"], "f": ref - dt.timedelta(days=HISTORY_DAYS)})
    return ProductInput(
        product_id=p["id"], category=p["category_name"], current_stock=int(p["stock"] or 0),
        original_price=float(p["original_price"]), current_price=float(p["current_price"]),
        cost_price=float(p["cost_price"]),
        days_to_expiry=None if p["expiration_date"] is None else (p["expiration_date"] - ref).days,
        history=[{"date": h["sale_date"].isoformat(), "quantity": float(h["quantity_sold"]),
                  "price": float(h["avg_selling_price"]), "discount_pct": float(h["discount_pct"])} for h in hist],
        default_elasticity=float(p.get("default_elasticity") or 1.5),
        competitor_unit_price=float(competitor_price) if competitor_price is not None else None,
        start_date=ref,
        context=ctx if ctx is not None else context.forecast_context(db, ref, 31),
    )


def predict(inp: ProductInput):
    return forecast(inp, registry.active)


def scenarios(inp: ProductInput, discounts: list[float]) -> list[dict]:
    return evaluate_scenarios(inp, registry.active, discounts)
