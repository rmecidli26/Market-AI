-- SYNTHETIC demonstration context (weather + customer traffic) for the demo sales history.
-- NOT real weather or real customer counts. Every row is flagged is_synthetic = TRUE.
SELECT setseed(0.1001);

-- daily: Baku-like seasonal temperature curve + random rain; customers follow the synthetic sales volume
INSERT INTO daily_context (context_date, temp_c, precip_mm, customers, source, is_synthetic)
SELECT d::date,
       round((15.5 - 11.5 * cos(2 * pi() * (EXTRACT(DOY FROM d) - 15) / 365.25) + (random() - 0.5) * 6)::numeric, 1),
       CASE WHEN random() < 0.18 THEN round((random() * 12)::numeric, 1) ELSE 0 END,
       GREATEST(40, round(COALESCE(s.units, 0) / 2.4 * (0.9 + random() * 0.2)))::int,
       'DEMO', TRUE
FROM generate_series(CURRENT_DATE - 365, CURRENT_DATE - 1, INTERVAL '1 day') d
LEFT JOIN (SELECT sale_date, sum(quantity_sold) AS units FROM historical_sales GROUP BY sale_date) s ON s.sale_date = d::date
ON CONFLICT (context_date) DO NOTHING;

-- hourly: weekday profile peaks after work (17-20), weekend profile peaks around midday
INSERT INTO hourly_traffic (traffic_date, hour, customers, source, is_synthetic)
SELECT x.context_date, h.hour,
       GREATEST(0, round(x.customers * h.share / h.total * (0.85 + random() * 0.3)))::int, 'DEMO', TRUE
FROM daily_context x
CROSS JOIN LATERAL (
    SELECT hr AS hour, sh AS share, sum(sh) OVER () AS total
    FROM unnest(ARRAY[8,9,10,11,12,13,14,15,16,17,18,19,20,21,22],
                CASE WHEN EXTRACT(ISODOW FROM x.context_date) >= 6
                     THEN ARRAY[3,5,8,10,12,12,11,10,9,8,8,7,6,4,2]::numeric[]
                     ELSE ARRAY[4,5,5,6,8,9,7,6,7,10,13,13,10,6,3]::numeric[] END) AS t(hr, sh)
) h
WHERE x.is_synthetic
ON CONFLICT DO NOTHING;

-- unit cost for the synthetic sales (current cost price)
UPDATE historical_sales h SET unit_cost = p.cost_price FROM products p WHERE p.id = h.product_id AND h.is_synthetic AND h.unit_cost IS NULL;
