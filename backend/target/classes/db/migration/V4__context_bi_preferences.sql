-- V4: per-user preferences, store context (weather + customer traffic), time-slot pricing, BI views for Power BI / Excel.

-- 1) per-user interface preferences (theme, accent colour, show boycott products, ...)
ALTER TABLE users ADD COLUMN preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 2) daily store context used by the demand model
CREATE TABLE daily_context (
    context_date  DATE PRIMARY KEY,
    temp_c        NUMERIC(5, 2),
    precip_mm     NUMERIC(6, 2) CHECK (precip_mm IS NULL OR precip_mm >= 0),
    customers     INTEGER CHECK (customers IS NULL OR customers >= 0),
    source        VARCHAR(30) NOT NULL DEFAULT 'MANUAL',   -- MANUAL | IMPORT | POS | OPEN_METEO
    is_synthetic  BOOLEAN     NOT NULL DEFAULT FALSE,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3) customers per hour (from POS sales or an uploaded file) -> time-of-day pricing
CREATE TABLE hourly_traffic (
    traffic_date DATE     NOT NULL,
    hour         SMALLINT NOT NULL CHECK (hour BETWEEN 0 AND 23),
    customers    INTEGER  NOT NULL CHECK (customers >= 0),
    source       VARCHAR(30) NOT NULL DEFAULT 'POS',
    is_synthetic BOOLEAN  NOT NULL DEFAULT FALSE,
    PRIMARY KEY (traffic_date, hour)
);

-- 4) unit cost at the time of the sale, so profit is exact even when costs change later
ALTER TABLE historical_sales ADD COLUMN unit_cost NUMERIC(12, 2) CHECK (unit_cost IS NULL OR unit_cost >= 0);

-- 5) time-slot schedule + context explanation stored with every recommendation
ALTER TABLE price_recommendations ADD COLUMN slot_schedule_json TEXT;
ALTER TABLE price_recommendations ADD COLUMN context_json TEXT;

-- 6) new settings
INSERT INTO app_settings (setting_key, setting_value, description) VALUES
 ('pricing.floor_step', '0.01', 'Price floor = cost + this amount (AZN): a discount never reaches the cost price'),
 ('pricing.time_slots', '08-12,12-16,16-20,20-23', 'Time-of-day slots used for slot discounts (store opening hours)'),
 ('store.latitude', '40.4093', 'Store location for the weather forecast (default: Baku)'),
 ('store.longitude', '49.8671', 'Store location for the weather forecast (default: Baku)'),
 ('weather.enabled', 'true', 'Fetch the daily weather forecast from Open-Meteo (free, no API key)')
ON CONFLICT (setting_key) DO NOTHING;

-- 7) the import job types grow: sales history and store context can be uploaded too
ALTER TABLE import_jobs DROP CONSTRAINT IF EXISTS import_jobs_import_type_check;

-- 8) Power BI / Excel: one tidy fact view + dimensions (connect Power BI straight to PostgreSQL)
CREATE VIEW bi_sales_fact AS
SELECT h.sale_date                                         AS date,
       to_char(h.sale_date, 'IYYY-"W"IW')                  AS iso_week,
       to_char(h.sale_date, 'YYYY-MM')                     AS month,
       EXTRACT(ISODOW FROM h.sale_date)::int               AS weekday,
       (EXTRACT(ISODOW FROM h.sale_date) >= 6)              AS is_weekend,
       p.id                                                AS product_id,
       p.barcode,
       p.name                                              AS product,
       c.name                                              AS category,
       c.name_az                                           AS category_az,
       p.boycott_status,
       h.quantity_sold                                     AS units,
       h.avg_selling_price                                 AS unit_price,
       h.original_price,
       h.discount_pct,
       (h.discount_pct > 0)                                AS discounted,
       h.revenue,
       round(h.quantity_sold * COALESCE(h.unit_cost, p.cost_price), 2)                  AS cost,
       round(h.revenue - h.quantity_sold * COALESCE(h.unit_cost, p.cost_price), 2)      AS profit,
       round(h.quantity_sold * (h.original_price - h.avg_selling_price), 2)             AS discount_amount,
       x.temp_c, x.precip_mm, x.customers,
       h.is_synthetic
FROM historical_sales h
JOIN products p   ON p.id = h.product_id
JOIN categories c ON c.id = p.category_id
LEFT JOIN daily_context x ON x.context_date = h.sale_date;

CREATE VIEW bi_waste_fact AS
SELECT t.created_at::date AS date, p.id AS product_id, p.barcode, p.name AS product, c.name AS category,
       -t.quantity_change AS units, round(-t.quantity_change * COALESCE(t.unit_cost, p.cost_price), 2) AS cost
FROM inventory_transactions t
JOIN products p ON p.id = t.product_id JOIN categories c ON c.id = p.category_id
WHERE t.type = 'EXPIRED_WRITEOFF';
