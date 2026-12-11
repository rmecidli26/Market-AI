"""Train the demand model.

Usage:
    python -m scripts.train                 # read history from PostgreSQL (ML_DATABASE_URL)
    python -m scripts.train --csv data.csv  # read from a CSV with the same columns
"""
import argparse
import json

import pandas as pd

from app.config import settings
from app.models import InsufficientDataError, ModelRegistry, train


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", help="CSV with product_id,sale_date,quantity_sold,avg_selling_price,"
                                  "original_price,discount_pct,days_to_expiry,category[,is_synthetic]")
    ap.add_argument("--model-dir", default=settings.model_dir)
    args = ap.parse_args()
    if args.csv:
        raw = pd.read_csv(args.csv)
    else:
        from app.data import load_history
        raw = load_history()
    synthetic = "is_synthetic" in raw and bool(raw["is_synthetic"].astype(bool).all())
    try:
        model = train(raw, synthetic=synthetic)
    except InsufficientDataError as exc:
        print(f"Not trained: {exc}")
        raise SystemExit(2)
    path = ModelRegistry(args.model_dir).save(model)
    print(json.dumps({"saved": str(path), "best": model.name, "note": model.data_note,
                      "metrics": model.all_metrics}, indent=2))


if __name__ == "__main__":
    main()
