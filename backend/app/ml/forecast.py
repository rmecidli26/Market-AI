"""Demand forecasting for a single product over its remaining shelf life, plus discount scenarios."""
from __future__ import annotations

import datetime as dt
import math
from dataclasses import dataclass

import numpy as np
import pandas as pd

from .features import ALL_FEATURES, calendar_features, clip_dte, context_features, lag_features_from_history, price_features
from .models import TrainedModel

MIN_HISTORY_DAYS_FOR_MODEL = 14
MAX_HORIZON_DAYS = 30


@dataclass
class ProductInput:
    product_id: int
    category: str
    current_stock: int
    original_price: float
    current_price: float
    cost_price: float
    days_to_expiry: int | None  # None = no expiry date
    history: list[dict]          # [{"date": "YYYY-MM-DD", "quantity": n, "price": p, "discount_pct": d}]
    default_elasticity: float = 1.5
    competitor_unit_price: float | None = None  # verified & fresh, same unit basis as our price
    competitor_cross_elasticity: float = 0.5
    start_date: dt.date | None = None
    context: dict | None = None  # {"YYYY-MM-DD": {"temp_c", "precip_mm", "customers_idx"}}


@dataclass
class Forecast:
    method: str
    horizon_days: int
    daily: list[float]
    expected_daily: float
    expected_demand: float
    expected_sold: float
    expected_unsold: float
    prob_unsold: float
    sigma_total: float
    explanation: str
    model_version: str | None


def horizon_for(days_to_expiry: int | None) -> int:
    """Selling days left. Expires in 3 days -> 3 selling days; expires today -> 1 (today only)."""
    if days_to_expiry is None:
        return MAX_HORIZON_DAYS
    if days_to_expiry < 0:
        return 0
    return min(max(days_to_expiry, 1), MAX_HORIZON_DAYS)


def _normal_cdf(x: float) -> float:
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def _normal_pdf(x: float) -> float:
    return math.exp(-0.5 * x * x) / math.sqrt(2 * math.pi)


def sold_and_unsold(mu: float, sigma: float, stock: float) -> tuple[float, float, float]:
    """Expected units sold = E[min(D, S)] for D ~ Normal(mu, sigma). Returns (sold, unsold, P(unsold>0))."""
    if stock <= 0:
        return 0.0, 0.0, 0.0
    if sigma <= 1e-9:
        sold = min(mu, stock)
        return sold, stock - sold, 1.0 if mu < stock else 0.0
    z = (mu - stock) / sigma
    excess = (mu - stock) * _normal_cdf(z) + sigma * _normal_pdf(z)  # E[(D - S)+]
    sold = min(max(mu - excess, 0.0), stock)
    p_unsold = _normal_cdf((stock - 0.5 - mu) / sigma)
    return sold, stock - sold, float(min(max(p_unsold, 0.0), 1.0))


def _competitor_multiplier(p: ProductInput, price: float) -> float:
    """Transparent heuristic: if a verified competitor sells cheaper, some demand shifts away."""
    if not p.competitor_unit_price or p.competitor_unit_price <= 0:
        return 1.0
    ratio = price / p.competitor_unit_price
    if ratio <= 1.0:
        return 1.0
    return float(ratio ** (-p.competitor_cross_elasticity))


def _history_series(p: ProductInput) -> pd.Series:
    if not p.history:
        return pd.Series(dtype=float)
    df = pd.DataFrame(p.history)
    df["date"] = pd.to_datetime(df["date"])
    s = df.groupby("date")["quantity"].sum().sort_index()
    full = pd.date_range(s.index.min(), s.index.max(), freq="D")
    return s.reindex(full, fill_value=0.0).astype(float)


def forecast(p: ProductInput, model: TrainedModel | None, discount_pct: float | None = None,
             rel_error_default: float = 0.35) -> Forecast:
    if discount_pct is None:
        discount_pct = max(0.0, (1 - p.current_price / p.original_price) * 100) if p.original_price > 0 else 0.0
    return forecast_many(p, model, [discount_pct], rel_error_default)[0]


def forecast_many(p: ProductInput, model: TrainedModel | None, discounts: list[float],
                  rel_error_default: float = 0.35) -> list[Forecast]:
    """Forecast demand over the remaining shelf life for each candidate discount."""
    horizon = horizon_for(p.days_to_expiry)
    if horizon == 0:
        expired = Forecast("EXPIRED", 0, [], 0, 0, 0, float(p.current_stock),
                           1.0 if p.current_stock > 0 else 0.0, 0,
                           "Product is expired: no further sales are possible.", None)
        return [expired for _ in discounts]

    series = _history_series(p)
    start = p.start_date or dt.date.today()
    use_model = model is not None and len(series) >= MIN_HISTORY_DAYS_FOR_MODEL
    paths = _model_paths(p, model, series, start, horizon, discounts) if use_model else None

    results = []
    for k, d in enumerate(discounts):
        price = round(p.original_price * (1 - d / 100.0), 2)
        if use_model:
            daily = paths[k]
            rel = model.category_rel_error.get(p.category, rel_error_default)
            variances = [(rel * x) ** 2 + x for x in daily]  # model error + Poisson noise
            method = f"ML_{model.name.upper()}"
            why = (f"{model.name} model ({model.version}) using {len(series)} days of history (incl. previous months), "
                   f"weekday/weekend, season, holidays, weather, customer traffic, days to expiry and a {d:.0f}% discount.")
        else:
            daily, variances, why = _baseline_path(p, series, start, horizon, d)
            method = "BASELINE_MOVING_AVERAGE"
        comp_mult = _competitor_multiplier(p, price)
        daily = [x * comp_mult for x in daily]
        variances = [v * comp_mult ** 2 for v in variances]
        if comp_mult < 1.0:
            why += f" Demand reduced to {comp_mult:.0%} because a verified competitor price is lower."
        mu = float(sum(daily))
        sigma = float(math.sqrt(sum(variances)))
        sold, unsold, p_unsold = sold_and_unsold(mu, sigma, p.current_stock)
        results.append(Forecast(method, horizon, [round(x, 3) for x in daily], mu / horizon, mu, sold, unsold,
                                p_unsold, sigma, why, model.version if use_model else None))
    return results


def _model_path(p: ProductInput, model: TrainedModel, series: pd.Series, start: dt.date, horizon: int,
                price: float, discount_pct: float) -> list[float]:
    return _model_paths(p, model, series, start, horizon, [discount_pct])[0]


def _model_paths(p: ProductInput, model: TrainedModel, series: pd.Series, start: dt.date, horizon: int,
                 discounts: list[float]) -> list[list[float]]:
    """Recursive multi-step forecast, batched over discount scenarios.

    Each predicted day feeds the next day's lag features (no future actuals are used).
    """
    histories = [list(series.values) for _ in discounts]
    out: list[list[float]] = [[] for _ in discounts]
    for i in range(horizon):
        day = start + dt.timedelta(days=i)
        dte = None if p.days_to_expiry is None else p.days_to_expiry - i
        cal = calendar_features(day)
        rows = []
        for k, d in enumerate(discounts):
            price = round(p.original_price * (1 - d / 100.0), 2)
            rows.append({
                **cal,
                **price_features(price, p.original_price, d),
                **lag_features_from_history(histories[k]),
                **context_features((p.context or {}).get(day.isoformat())),
                "days_to_expiry": clip_dte(dte),
                "category": p.category,
            })
        preds = model.predict(pd.DataFrame(rows)[ALL_FEATURES])
        for k, pred in enumerate(preds):
            val = max(float(pred), 0.0)
            out[k].append(val)
            histories[k].append(val)
    return out


def _baseline_path(p: ProductInput, series: pd.Series, start: dt.date, horizon: int,
                   discount_pct: float) -> tuple[list[float], list[float], str]:
    """Transparent fallback: recent average x weekday factor x constant-elasticity price effect."""
    if series.empty:
        return [0.0] * horizon, [0.0] * horizon, (
            "No sales history for this product: expected demand is 0. Record sales so the model can learn.")
    recent = series[-14:]
    level = float(recent.mean())
    std = float(recent.std()) if len(recent) > 1 else level ** 0.5
    dow_factor = {d: 1.0 for d in range(7)}
    if len(series) >= 28:
        by_dow = series.groupby(series.index.weekday).mean()
        overall = series.mean()
        if overall > 0:
            dow_factor = {d: float(by_dow.get(d, overall) / overall) for d in range(7)}
    # Remove the price effect present in the history, then apply the scenario discount.
    hist = pd.DataFrame(p.history)
    hist_disc = float(hist["discount_pct"].tail(14).mean()) if "discount_pct" in hist else 0.0
    e = p.default_elasticity
    level_full_price = level / ((1 - hist_disc / 100.0) ** (-e))
    price_effect = (1 - discount_pct / 100.0) ** (-e)
    daily, var = [], []
    for i in range(horizon):
        day = start + dt.timedelta(days=i)
        d = level_full_price * dow_factor[day.weekday()] * price_effect
        daily.append(max(d, 0.0))
        var.append((std * price_effect) ** 2)
    why = (f"Baseline: {len(recent)}-day average ({level:.1f}/day) x weekday factor x price elasticity "
           f"{e:.2f} (category default). Only {len(series)} days of history - the ML model needs at least "
           f"{MIN_HISTORY_DAYS_FOR_MODEL} days for this product (and a trained model).")
    return daily, var, why


def evaluate_scenarios(p: ProductInput, model: TrainedModel | None, discounts: list[float]) -> list[dict]:
    """Evaluate each candidate discount. Demand is forced non-decreasing in discount (isotonic guard)."""
    grid = sorted(set(round(float(x), 2) for x in discounts))
    forecasts = forecast_many(p, model, grid)
    rows = []
    best_demand = -1.0
    for d, f in zip(grid, forecasts):
        demand = max(f.expected_demand, best_demand)  # guard for non-monotone models (e.g. random forest)
        best_demand = demand
        if demand != f.expected_demand:
            sold, unsold, prob = sold_and_unsold(demand, f.sigma_total, p.current_stock)
        else:
            sold, unsold, prob = f.expected_sold, f.expected_unsold, f.prob_unsold
        price = round(p.original_price * (1 - d / 100.0), 2)
        revenue = sold * price
        rows.append({
            "discount_pct": d,
            "price": price,
            "expected_demand": round(demand, 3),
            "expected_sales": round(sold, 3),
            "expected_unsold": round(unsold, 3),
            "prob_unsold": round(prob, 4),
            "expected_revenue": round(revenue, 2),
            "expected_profit": round(revenue - p.cost_price * p.current_stock, 2),
            "waste_cost": round(unsold * p.cost_price, 2),
            "method": f.method,
            "model_version": f.model_version,
            "horizon_days": f.horizon_days,
            "explanation": f.explanation,
        })
    return rows
