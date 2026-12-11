"""Model training, time-based evaluation and the on-disk model registry."""
from __future__ import annotations

import datetime as dt
import json
import logging
import os
from dataclasses import dataclass, field
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, RegressorMixin
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from .features import FEATURE_SET_VERSION, ALL_FEATURES, CATEGORICAL_FEATURES, MONOTONE, NUMERIC_FEATURES, TARGET, build_training_frame

log = logging.getLogger(__name__)

try:  # XGBoost is in requirements.txt; the fallback keeps the service usable if the wheel is missing.
    from xgboost import XGBRegressor

    HAS_XGBOOST = True
except Exception:  # pragma: no cover - depends on environment
    HAS_XGBOOST = False

MIN_TRAIN_ROWS = 200
MIN_DISTINCT_DAYS = 60
TEST_FRACTION = 0.2


class InsufficientDataError(ValueError):
    pass


@dataclass
class TrainedModel:
    version: str
    name: str
    pipeline: Pipeline
    metrics: dict
    category_rel_error: dict[str, float]
    trained_at: str
    train_rows: int
    test_rows: int
    data_note: str
    all_metrics: dict = field(default_factory=dict)
    feature_set: int = FEATURE_SET_VERSION

    def predict(self, frame: pd.DataFrame) -> np.ndarray:
        preds = self.pipeline.predict(frame[ALL_FEATURES])
        return np.clip(preds, 0, None)


def _preprocessor(scale: bool) -> ColumnTransformer:
    numeric = StandardScaler() if scale else "passthrough"
    return ColumnTransformer(
        [
            ("num", numeric, NUMERIC_FEATURES),
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), CATEGORICAL_FEATURES),
        ]
    )


def candidate_models() -> dict[str, Pipeline]:
    # Monotone constraints are positional over the transformed matrix: numeric columns first.
    n_num = len(NUMERIC_FEATURES)
    mono = [MONOTONE.get(f, 0) for f in NUMERIC_FEATURES]
    models: dict[str, Pipeline] = {
        "linear_regression": Pipeline([("prep", _preprocessor(True)), ("model", LinearRegression())]),
        "random_forest": Pipeline([
            ("prep", _preprocessor(False)),
            ("model", RandomForestRegressor(n_estimators=200, min_samples_leaf=3, n_jobs=-1, random_state=42)),
        ]),
    }
    if HAS_XGBOOST:
        # categorical one-hot columns are unconstrained; their count is only known after fit,
        # so pass the constraint as a dict keyed by feature index via a tuple padded later.
        models["xgboost"] = Pipeline([
            ("prep", _preprocessor(False)),
            ("model", _MonotoneXGB(mono, n_num)),
        ])
    else:
        models["hist_gradient_boosting"] = Pipeline([
            ("prep", _preprocessor(False)),
            ("model", _MonotoneHGB(mono, n_num)),
        ])
    return models


class _MonotoneXGB(RegressorMixin, BaseEstimator):
    """XGBRegressor wrapper that pads monotone constraints to the fitted column count."""

    def __init__(self, mono: list[int] | None = None, n_num: int = 0):
        self.mono = mono
        self.n_num = n_num

    def fit(self, X, y):
        cons = tuple(list(self.mono) + [0] * (X.shape[1] - self.n_num))
        self.model_ = XGBRegressor(
            n_estimators=400, max_depth=6, learning_rate=0.05, subsample=0.9, colsample_bytree=0.9,
            monotone_constraints=cons, objective="reg:squarederror", random_state=42, n_jobs=4,
        )
        self.model_.fit(X, y)
        return self

    def predict(self, X):
        return self.model_.predict(X)


class _MonotoneHGB(_MonotoneXGB):
    def fit(self, X, y):
        cons = list(self.mono) + [0] * (X.shape[1] - self.n_num)
        self.model_ = HistGradientBoostingRegressor(max_iter=400, learning_rate=0.05, monotonic_cst=cons,
                                                    random_state=42)
        self.model_.fit(X, y)
        return self


def regression_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict:
    y_true = np.asarray(y_true, dtype=float)
    y_pred = np.asarray(y_pred, dtype=float)
    err = y_pred - y_true
    nz = y_true > 0
    mape = float(np.mean(np.abs(err[nz]) / y_true[nz]) * 100) if nz.any() else None
    return {
        "mae": float(np.mean(np.abs(err))),
        "rmse": float(np.sqrt(np.mean(err ** 2))),
        "mape": mape,
        "n": int(y_true.size),
    }


def time_split(frame: pd.DataFrame, test_fraction: float = TEST_FRACTION) -> tuple[pd.DataFrame, pd.DataFrame, pd.Timestamp]:
    """Chronological split on calendar dates (never random) to prevent leakage from the future."""
    days = np.sort(frame["sale_date"].unique())
    cutoff = pd.Timestamp(days[int(len(days) * (1 - test_fraction))])
    return frame[frame["sale_date"] < cutoff], frame[frame["sale_date"] >= cutoff], cutoff


def train(raw: pd.DataFrame, synthetic: bool = False) -> TrainedModel:
    frame = build_training_frame(raw)
    n_days = frame["sale_date"].nunique() if not frame.empty else 0
    if len(frame) < MIN_TRAIN_ROWS or n_days < MIN_DISTINCT_DAYS:
        raise InsufficientDataError(
            f"Need at least {MIN_TRAIN_ROWS} rows over {MIN_DISTINCT_DAYS} days; got {len(frame)} rows over {n_days} days. "
            "Predictions will use the transparent moving-average baseline until more history is recorded."
        )
    train_df, test_df, cutoff = time_split(frame)

    results: dict[str, dict] = {}
    fitted: dict[str, Pipeline] = {}
    # Naive reference: yesterday's 7-day mean. A model must beat this to be worth using.
    results["naive_rolling_mean_7"] = regression_metrics(test_df[TARGET], test_df["roll_mean_7"])
    for name, pipe in candidate_models().items():
        pipe.fit(train_df[ALL_FEATURES], train_df[TARGET])
        preds = np.clip(pipe.predict(test_df[ALL_FEATURES]), 0, None)
        results[name] = regression_metrics(test_df[TARGET], preds)
        fitted[name] = pipe
        log.info("model %s: %s", name, results[name])

    best = min(fitted, key=lambda n: results[n]["rmse"])
    best_pipe = fitted[best]

    # Per-category relative error on the test set -> used for unsold-probability uncertainty.
    test_pred = np.clip(best_pipe.predict(test_df[ALL_FEATURES]), 0, None)
    tmp = test_df.assign(pred=test_pred)
    rel: dict[str, float] = {}
    for cat, grp in tmp.groupby("category"):
        mean_actual = grp[TARGET].mean()
        rmse = float(np.sqrt(np.mean((grp["pred"] - grp[TARGET]) ** 2)))
        rel[str(cat)] = float(rmse / mean_actual) if mean_actual > 0 else 1.0

    # Refit the winner on all data (train + test) for production use.
    best_pipe = candidate_models()[best]
    best_pipe.fit(frame[ALL_FEATURES], frame[TARGET])

    now = dt.datetime.now(dt.timezone.utc)
    note = ("Trained on SYNTHETIC demonstration data" if synthetic else "Trained on recorded sales history") + \
        f"; time-based split at {cutoff.date()} ({int((1 - TEST_FRACTION) * 100)}/{int(TEST_FRACTION * 100)})."
    return TrainedModel(
        version=now.strftime("v%Y%m%d%H%M%S"),
        name=best,
        pipeline=best_pipe,
        metrics=results[best],
        category_rel_error=rel,
        trained_at=now.isoformat(),
        train_rows=int(len(train_df)),
        test_rows=int(len(test_df)),
        data_note=note,
        all_metrics=results,
    )


class ModelRegistry:
    def __init__(self, directory: str | os.PathLike):
        self.dir = Path(directory)
        self.dir.mkdir(parents=True, exist_ok=True)
        self._active: TrainedModel | None = None

    @property
    def active(self) -> TrainedModel | None:
        if self._active is None:
            self._active = self._load_latest()
        return self._active

    def save(self, model: TrainedModel) -> Path:
        path = self.dir / f"model_{model.version}.joblib"
        joblib.dump(model, path)
        meta = {k: getattr(model, k) for k in
                ("version", "name", "metrics", "category_rel_error", "trained_at", "train_rows", "test_rows",
                 "data_note", "all_metrics")}
        (self.dir / "latest.json").write_text(json.dumps({"file": path.name, **meta}, indent=2))
        self._active = model
        return path

    def _load_latest(self) -> TrainedModel | None:
        meta = self.dir / "latest.json"
        if not meta.exists():
            return None
        try:
            model = joblib.load(self.dir / json.loads(meta.read_text())["file"])
            if getattr(model, "feature_set", 1) != FEATURE_SET_VERSION:
                log.warning("saved model uses an older feature set - retrain it")
                return None
            return model
        except Exception as exc:  # corrupted or incompatible model file
            log.warning("could not load model: %s", exc)
            return None

    def metadata(self) -> dict | None:
        meta = self.dir / "latest.json"
        return json.loads(meta.read_text()) if meta.exists() else None
