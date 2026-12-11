# Database

* `migrations/` - Flyway migrations, always applied (schema, reference data, researched boycott seed).
  Packaged into the backend jar as `classpath:db/migration`.
* `demo/` - `V1000__synthetic_demo_data.sql`, the **synthetic** demonstration dataset
  (`classpath:db/demo`, only when `FLYWAY_LOCATIONS` includes it). Every row is flagged `is_synthetic`.

`market_normalize()` (V2) must stay identical to `TextNormalizer` (Java) and `app/normalize.py` (Python);
all three are covered by tests with the same expectations.

To apply manually without the backend:

```bash
for f in migrations/V*.sql demo/V*.sql; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction -f "$f"; done
```
