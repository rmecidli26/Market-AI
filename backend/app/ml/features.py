"""Feature engineering shared by training and prediction (single source of truth)."""
from __future__ import annotations

import datetime as dt

import numpy as np
import pandas as pd

# Fixed-date public holidays in Azerbaijan. Movable religious holidays (Ramazan / Qurban
# bayramı) change every year and are not included; they can be added via EXTRA_HOLIDAYS.
AZ_FIXED_HOLIDAYS = {
    (1, 1), (1, 2), (3, 8), (3, 20), (3, 21), (3, 22), (3, 23), (3, 24),
    (5, 9), (5, 28), (6, 15), (6, 26), (11, 8), (11, 9), (12, 31),
}
EXTRA_HOLIDAYS: set[dt.date] = set()

NON_PERISHABLE_DTE = 60  # days_to_expiry value used for "far from expiry / unknown"

NUMERIC_FEATURES = [
    "discount_pct", "price_ratio", "log_price", "days_to_expiry",
    "dow", "month", "doy_sin", "doy_cos", "is_weekend", "is_holiday",
    "lag_1", "lag_7", "roll_mean_7", "roll_mean_28", "roll_std_7",
    # previous months: same weekday 4 weeks ago and the ~3-month level
    "lag_28", "roll_mean_90",
    # store context: weather and customer traffic of that day
    "temp_c", "precip_mm", "customers_idx",
]
FEATURE_SET_VERSION = 2  # bump when the feature list changes; older saved models are then ignored
CATEGORICAL_FEATURES = ["category"]
ALL_FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES
TARGET = "quantity_sold"
LAG_COLUMNS = ["lag_1", "lag_7", "roll_mean_7", "roll_mean_28", "roll_std_7", "lag_28", "roll_mean_90"]
CONTEXT_DEFAULTS = {"temp_c": 15.0, "precip_mm": 0.0, "customers_idx": 1.0}

# Monotonic constraints: more discount -> not less demand; higher relative price -> not more demand.
MONOTONE = {"discount_pct": 1, "price_ratio": -1}


def is_holiday(day: dt.date) -> int:
    return int((day.month, day.day) in AZ_FIXED_HOLIDAYS or day in EXTRA_HOLIDAYS)


def calendar_features(day: dt.date) -> dict:
    doy = day.timetuple().tm_yday
    dow = day.weekday()  # Monday = 0
    return {
        "dow": dow,
        "month": day.month,
        "doy_sin": float(np.sin(2 * np.pi * doy / 365.25)),
        "doy_cos": float(np.cos(2 * np.pi * doy / 365.25)),
        "is_weekend": int(dow >= 5),
        "is_holiday": is_holiday(day),
    }


def price_features(price: float, original_price: float, discount_pct: float) -> dict:
    ratio = price / original_price if original_price > 0 else 1.0
    return {
        "discount_pct": float(discount_pct),
        "price_ratio": float(ratio),
        "log_price": float(np.log(max(price, 0.01))),
    }


def clip_dte(value) -> float:
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return float(NON_PERISHABLE_DTE)
    return float(min(max(int(value), 0), NON_PERISHABLE_DTE))


def context_features(ctx: dict | None) -> dict:
    """Weather / customer-traffic features for one day; missing values fall back to neutral defaults."""
    out = dict(CONTEXT_DEFAULTS)
    for k in out:
        v = (ctx or {}).get(k)
        if v is not None and not (isinstance(v, float) and np.isnan(v)):
            out[k] = float(v)
    return out


def lag_features_from_history(quantities: list[float]) -> dict:
    """Lag features for the NEXT day given the ordered daily history (oldest -> newest)."""
    q = np.asarray(quantities, dtype=float)
    if q.size == 0:
        return {k: 0.0 for k in LAG_COLUMNS}
    last7 = q[-7:]
    m28 = float(q[-28:].mean())
    return {
        "lag_1": float(q[-1]),
        "lag_7": float(q[-7]) if q.size >= 7 else float(q.mean()),
        "roll_mean_7": float(last7.mean()),
        "roll_mean_28": m28,
        "roll_std_7": float(last7.std()) if last7.size > 1 else 0.0,
        "lag_28": float(q[-28]) if q.size >= 28 else m28,
        "roll_mean_90": float(q[-90:].mean()),
    }


def build_training_frame(df: pd.DataFrame) -> pd.DataFrame:
    """Turn raw daily history (one row per product-day) into a model-ready frame.

    Expected columns: product_id, sale_date, quantity_sold, avg_selling_price, original_price,
    discount_pct, days_to_expiry, category.
    Lag features only use strictly earlier days (shift(1)) so there is no target leakage.
    Note: stock_before is deliberately NOT a feature - in sales logs it mechanically contains the
    same day's sales, which would leak the target. Stock is applied as a cap at prediction time.
    """
    data = df.copy()
    data["sale_date"] = pd.to_datetime(data["sale_date"])
    data = data.sort_values(["product_id", "sale_date"]).reset_index(drop=True)
    for col in ("quantity_sold", "avg_selling_price", "original_price", "discount_pct"):
        data[col] = pd.to_numeric(data[col], errors="coerce")
    data = data.dropna(subset=["quantity_sold", "avg_selling_price", "original_price"])

    g = data.groupby("product_id")["quantity_sold"]
    shifted = g.shift(1)
    data["lag_1"] = shifted
    data["lag_7"] = g.shift(7)
    data["roll_mean_7"] = shifted.groupby(data["product_id"]).transform(lambda s: s.rolling(7, min_periods=1).mean())
    data["roll_mean_28"] = shifted.groupby(data["product_id"]).transform(lambda s: s.rolling(28, min_periods=1).mean())
    data["roll_std_7"] = shifted.groupby(data["product_id"]).transform(lambda s: s.rolling(7, min_periods=2).std())
    data["lag_28"] = g.shift(28)
    data["roll_mean_90"] = shifted.groupby(data["product_id"]).transform(lambda s: s.rolling(90, min_periods=1).mean())
    data["lag_7"] = data["lag_7"].fillna(data["roll_mean_7"])
    data["lag_28"] = data["lag_28"].fillna(data["roll_mean_28"])
    data["roll_std_7"] = data["roll_std_7"].fillna(0.0)
    data = data.dropna(subset=["lag_1"])  # first day of each product has no history

    dates = data["sale_date"].dt
    doy = dates.dayofyear
    data["dow"] = dates.weekday
    data["month"] = dates.month
    data["doy_sin"] = np.sin(2 * np.pi * doy / 365.25)
    data["doy_cos"] = np.cos(2 * np.pi * doy / 365.25)
    data["is_weekend"] = (data["dow"] >= 5).astype(int)
    data["is_holiday"] = [is_holiday(d.date()) for d in data["sale_date"]]
    data["price_ratio"] = data["avg_selling_price"] / data["original_price"]
    data["log_price"] = np.log(data["avg_selling_price"].clip(lower=0.01))
    data["discount_pct"] = data["discount_pct"].fillna(0.0)
    data["days_to_expiry"] = data["days_to_expiry"].apply(clip_dte)
    data["category"] = data["category"].fillna("Other").astype(str)
    for col, default in CONTEXT_DEFAULTS.items():  # weather / traffic, optional
        data[col] = pd.to_numeric(data[col], errors="coerce").fillna(default) if col in data else default
    return data
