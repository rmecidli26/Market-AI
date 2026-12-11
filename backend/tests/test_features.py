import datetime as dt

from app.ml.features import ALL_FEATURES, build_training_frame, is_holiday, lag_features_from_history


def test_lags_use_only_past_values(small_history):
    frame = build_training_frame(small_history)
    assert set(ALL_FEATURES).issubset(frame.columns)
    # lag_1 on day t must equal the target on day t-1 (no same-day leakage)
    shifted = small_history["quantity_sold"].shift(1).iloc[1:].reset_index(drop=True)
    assert (frame["lag_1"].reset_index(drop=True) == shifted).all()
    assert "stock_before" not in ALL_FEATURES


def test_holidays():
    assert is_holiday(dt.date(2026, 3, 21))  # Novruz
    assert not is_holiday(dt.date(2026, 4, 2))


def test_lag_features_empty_history():
    assert lag_features_from_history([])["roll_mean_7"] == 0.0
