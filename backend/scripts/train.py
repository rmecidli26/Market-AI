"""Train the demand model from the PostgreSQL sales history (same as the admin "Train model" button).

Usage (from backend/):  python -m scripts.train
"""
import json

from app.db import transaction
from app.migrate import migrate
from app.ml_service import train_model


def main():
    migrate()
    with transaction() as db:
        print(json.dumps(train_model(db), indent=2, default=str))


if __name__ == "__main__":
    main()
