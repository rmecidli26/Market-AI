"""Market AI ML microservice (internal; called by the Spring Boot backend)."""
from __future__ import annotations

import datetime as dt
import hmac
import logging

from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from . import excel
from .config import settings
from .data import load_history
from .forecast import ProductInput, evaluate_scenarios, forecast
from .models import HAS_XGBOOST, InsufficientDataError, ModelRegistry, train

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("ml-service")
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

app = FastAPI(title="Market AI ML Service", version="1.0.0")
registry = ModelRegistry(settings.model_dir)


def require_key(x_internal_key: str | None = Header(default=None)):
    if settings.internal_api_key and not hmac.compare_digest(x_internal_key or "", settings.internal_api_key):
        raise HTTPException(status_code=401, detail="invalid internal key")


# ---------- schemas ----------
class HistoryPoint(BaseModel):
    date: dt.date
    quantity: float = Field(ge=0)
    price: float = Field(ge=0)
    discount_pct: float = Field(default=0, ge=0, le=100)


class ProductIn(BaseModel):
    product_id: int
    category: str
    current_stock: int = Field(ge=0)
    original_price: float = Field(gt=0)
    current_price: float = Field(gt=0)
    cost_price: float = Field(ge=0)
    days_to_expiry: int | None = None
    default_elasticity: float = Field(default=1.5, ge=0, le=10)
    competitor_unit_price: float | None = Field(default=None, gt=0)
    history: list[HistoryPoint] = []

    def to_input(self) -> ProductInput:
        return ProductInput(
            product_id=self.product_id, category=self.category, current_stock=self.current_stock,
            original_price=self.original_price, current_price=self.current_price, cost_price=self.cost_price,
            days_to_expiry=self.days_to_expiry, default_elasticity=self.default_elasticity,
            competitor_unit_price=self.competitor_unit_price,
            history=[{"date": h.date.isoformat(), "quantity": h.quantity, "price": h.price,
                      "discount_pct": h.discount_pct} for h in self.history],
        )


class PredictRequest(BaseModel):
    products: list[ProductIn] = Field(max_length=2000)


class ScenarioItem(BaseModel):
    product: ProductIn
    discounts: list[float] = Field(min_length=1, max_length=101)


class ScenarioRequest(BaseModel):
    items: list[ScenarioItem] = Field(max_length=500)


class ExportColumn(BaseModel):
    key: str
    header: str


class ExportRequest(BaseModel):
    title: str = Field(max_length=100)
    columns: list[ExportColumn]
    rows: list[dict] = Field(max_length=100_000)
    red_rule: dict | None = None
    note: str | None = None


# ---------- endpoints ----------
@app.get("/health")
def health():
    return {"status": "ok", "model_loaded": registry.active is not None, "xgboost": HAS_XGBOOST}


@app.get("/model", dependencies=[Depends(require_key)])
def model_info():
    meta = registry.metadata()
    return {"trained": meta is not None, **(meta or {}), "xgboost_available": HAS_XGBOOST}


@app.post("/train", dependencies=[Depends(require_key)])
def train_model():
    raw = load_history()
    synthetic = bool(len(raw)) and bool(raw["is_synthetic"].all())
    try:
        model = train(raw, synthetic=synthetic)
    except InsufficientDataError as exc:
        return {"trained": False, "reason": str(exc), "rows": int(len(raw))}
    registry.save(model)
    return {
        "trained": True, "version": model.version, "best_model": model.name, "metrics": model.metrics,
        "all_metrics": model.all_metrics, "train_rows": model.train_rows, "test_rows": model.test_rows,
        "data_note": model.data_note, "synthetic": synthetic,
    }


@app.post("/predict", dependencies=[Depends(require_key)])
def predict(req: PredictRequest):
    model = registry.active
    out = []
    for p in req.products:
        f = forecast(p.to_input(), model)
        out.append({
            "product_id": p.product_id, "method": f.method, "model_version": f.model_version,
            "horizon_days": f.horizon_days, "daily": f.daily, "expected_daily": round(f.expected_daily, 3),
            "expected_total_sales": round(f.expected_sold, 3), "expected_demand": round(f.expected_demand, 3),
            "expected_unsold": round(f.expected_unsold, 3), "prob_unsold": round(f.prob_unsold, 4),
            "explanation": f.explanation,
        })
    return {"predictions": out}


@app.post("/scenarios", dependencies=[Depends(require_key)])
def scenarios(req: ScenarioRequest):
    model = registry.active
    return {"results": [{"product_id": it.product.product_id,
                         "scenarios": evaluate_scenarios(it.product.to_input(), model, it.discounts)}
                        for it in req.items]}


def _excel_error(exc: excel.ExcelFileError):
    raise HTTPException(status_code=400, detail=str(exc))


@app.post("/excel/products/parse", dependencies=[Depends(require_key)])
async def parse_products(file: UploadFile = File(...)):
    content = await file.read(excel.MAX_FILE_BYTES + 1)
    try:
        return excel.parse_products(content)
    except excel.ExcelFileError as exc:
        _excel_error(exc)


@app.post("/excel/competitors/parse", dependencies=[Depends(require_key)])
async def parse_competitors(file: UploadFile = File(...)):
    content = await file.read(excel.MAX_FILE_BYTES + 1)
    try:
        return excel.parse_competitors(content)
    except excel.ExcelFileError as exc:
        _excel_error(exc)


@app.get("/excel/templates/{kind}", dependencies=[Depends(require_key)])
def template(kind: str):
    if kind == "products":
        data = excel.product_template()
    elif kind == "competitors":
        data = excel.competitor_template()
    else:
        raise HTTPException(status_code=404, detail="unknown template")
    return Response(content=data, media_type=XLSX)


@app.post("/excel/export", dependencies=[Depends(require_key)])
def export(req: ExportRequest):
    data = excel.export_table(req.title, [c.model_dump() for c in req.columns], req.rows, req.red_rule, req.note)
    return Response(content=data, media_type=XLSX)
