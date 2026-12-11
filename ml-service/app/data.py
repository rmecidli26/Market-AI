"""Read-only access to the training data in PostgreSQL."""
from __future__ import annotations

import pandas as pd

from .config import settings

HISTORY_SQL = """
SELECT h.product_id, h.sale_date, h.quantity_sold, h.avg_selling_price, h.original_price,
       h.discount_pct, h.days_to_expiry, c.name AS category, h.is_synthetic
FROM historical_sales h
JOIN products p ON p.id = h.product_id
JOIN categories c ON c.id = p.category_id
ORDER BY h.product_id, h.sale_date
"""


def load_history() -> pd.DataFrame:
    import psycopg  # imported lazily so unit tests do not need a database driver

    with psycopg.connect(settings.database_url, autocommit=True) as conn:
        conn.execute("SET default_transaction_read_only = on")
        with conn.cursor() as cur:
            cur.execute(HISTORY_SQL)
            cols = [d.name for d in cur.description]
            return pd.DataFrame(cur.fetchall(), columns=cols)
