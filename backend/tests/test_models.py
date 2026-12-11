import pandas as pd
import pytest

from app.ml.models import InsufficientDataError, ModelRegistry, regression_metrics, time_split, train
from app.ml.features import build_training_frame


def test_metrics():
    m = regression_metrics([10, 20, 0], [12, 18, 1])
    assert m["mae"] == pytest.approx(5 / 3)
    assert m["rmse"] == pytest.approx(((4 + 4 + 1) / 3) ** 0.5)
    assert m["mape"] == pytest.approx((0.2 + 0.1) / 2 * 100)  # zero actuals excluded from MAPE


def test_time_split_is_chronological(demo_history):
    frame = build_training_frame(demo_history)
    tr, te, cutoff = time_split(frame)
    assert tr["sale_date"].max() < cutoff <= te["sale_date"].min()
    assert len(te) / len(frame) == pytest.approx(0.2, abs=0.02)


def test_insufficient_data_raises(small_history):
    with pytest.raises(InsufficientDataError):
        train(small_history.head(30))


def test_training_beats_naive_baseline(demo_history, tmp_path):
    model = train(demo_history, synthetic=True)
    assert {"linear_regression", "random_forest", "naive_rolling_mean_7"} <= set(model.all_metrics)
    assert model.metrics["rmse"] < model.all_metrics["naive_rolling_mean_7"]["rmse"]
    assert "SYNTHETIC" in model.data_note
    reg = ModelRegistry(tmp_path)
    reg.save(model)
    assert ModelRegistry(tmp_path).active.version == model.version
