"""Forecast one product from a CSV of its daily history.

    python -m scripts.predict --csv history.csv --category Dairy --stock 100 --price 2.0 \
        --cost 1.3 --days-to-expiry 3 --discounts 0,10,20,30
"""
import argparse
import json

import pandas as pd

from app.config import settings
from app.forecast import ProductInput, evaluate_scenarios
from app.models import ModelRegistry


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", required=True, help="columns: date,quantity,price,discount_pct")
    ap.add_argument("--category", required=True)
    ap.add_argument("--stock", type=int, required=True)
    ap.add_argument("--price", type=float, required=True)
    ap.add_argument("--cost", type=float, required=True)
    ap.add_argument("--days-to-expiry", type=int)
    ap.add_argument("--discounts", default="0,10,20,30")
    ap.add_argument("--model-dir", default=settings.model_dir)
    a = ap.parse_args()
    hist = pd.read_csv(a.csv).to_dict("records")
    p = ProductInput(0, a.category, a.stock, a.price, a.price, a.cost, a.days_to_expiry, hist)
    model = ModelRegistry(a.model_dir).active
    rows = evaluate_scenarios(p, model, [float(x) for x in a.discounts.split(",")])
    print(json.dumps(rows, indent=2))


if __name__ == "__main__":
    main()
