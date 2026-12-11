import pytest

fastapi = pytest.importorskip("fastapi")
pytest.importorskip("httpx")
from fastapi.testclient import TestClient  # noqa: E402

from app import main  # noqa: E402


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "registry", main.ModelRegistry(tmp_path))
    return TestClient(main.app)


def test_health(client):
    assert client.get("/health").json()["status"] == "ok"


def test_predict_without_model_uses_baseline(client):
    hist = [{"date": f"2026-11-{d:02d}", "quantity": 15, "price": 2.0, "discount_pct": 0} for d in range(1, 21)]
    body = {"products": [{"product_id": 1, "category": "Dairy", "current_stock": 100, "original_price": 2.0,
                          "current_price": 2.0, "cost_price": 1.3, "days_to_expiry": 3, "history": hist}]}
    pred = client.post("/predict", json=body).json()["predictions"][0]
    assert pred["method"] == "BASELINE_MOVING_AVERAGE"
    assert pred["expected_total_sales"] == pytest.approx(45, rel=0.05)
    assert pred["expected_unsold"] == pytest.approx(55, rel=0.05)


def test_scenarios_endpoint_validates(client):
    assert client.post("/scenarios", json={"items": [{"product": {}, "discounts": []}]}).status_code == 422


def test_template_download(client):
    r = client.get("/excel/templates/products")
    assert r.status_code == 200 and r.content[:2] == b"PK"
