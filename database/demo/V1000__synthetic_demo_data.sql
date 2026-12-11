-- =====================================================================
-- SYNTHETIC DEMONSTRATION DATA - NOT REAL SUPERMARKET DATA.
-- Loaded only when MARKETAI_DEMO_DATA=true (Flyway location classpath:db/demo).
-- Local brands below ("Kənd Süd", "Çörəkçi", ...) are fictional.
-- Real global brands are used only so the boycott matcher can be demonstrated;
-- their prices, stock and sales here are invented.
-- All dates are relative to the day the migration runs.
-- =====================================================================

SELECT setseed(0.4242);

INSERT INTO suppliers (name, contact_email, phone)
VALUES ('Synthetic Dairy Supplier LLC', 'dairy@example.com', '+994 00 000 00 01'),
       ('Synthetic Bakery Supplier LLC', 'bakery@example.com', '+994 00 000 00 02'),
       ('Synthetic FMCG Distributor LLC', 'fmcg@example.com', '+994 00 000 00 03'),
       ('Synthetic Fresh Produce LLC', 'fresh@example.com', '+994 00 000 00 04');

CREATE TEMP TABLE demo_products (
    sku          TEXT, name TEXT, brand TEXT, category TEXT, supplier TEXT,
    size         NUMERIC, unit TEXT, cost NUMERIC, price NUMERIC, stock INT, exp_offset INT,
    base_daily   NUMERIC, elasticity NUMERIC, shelf_life INT, season_amp NUMERIC, barcode TEXT
) ON COMMIT DROP;

INSERT INTO demo_products VALUES
('MILK1L',  'Pasteurized Milk 1L',            'Kənd Süd',      'Dairy',              'Synthetic Dairy Supplier LLC',  1,    'L',  1.30, 2.00, 100,   3, 14, 1.8,   7,  0.00, '2000000000011'),
('YOG500',  'Natural Yogurt 500g',            'Kənd Süd',      'Dairy',              'Synthetic Dairy Supplier LLC',  500,  'G',  0.95, 1.60,  60,   5,  9, 1.6,  14,  0.05, '2000000000028'),
('KEFIR1L', 'Kefir 1L',                       'Kənd Süd',      'Dairy',              'Synthetic Dairy Supplier LLC',  1,    'L',  1.10, 1.90,  45,   2,  7, 1.7,   7,  0.05, '2000000000035'),
('BUT200',  'Butter 82% 200g',                'Kənd Süd',      'Dairy',              'Synthetic Dairy Supplier LLC',  200,  'G',  2.80, 4.20,  40,  25,  5, 1.2,  45,  0.00, '2000000000042'),
('QAY400',  'Sour Cream (Qaymaq) 400g',       'Kənd Süd',      'Dairy',              'Synthetic Dairy Supplier LLC',  400,  'G',  1.05, 1.80,  28,   1,  5, 1.6,  10,  0.00, '2000000000059'),
('CHS400',  'White Cheese 400g',              'Qafqaz Pendir', 'Dairy',              'Synthetic Dairy Supplier LLC',  400,  'G',  4.20, 6.50,  30,  12,  3, 1.3,  30,  0.00, '2000000000066'),
('BRDW',    'White Bread Loaf',               'Çörəkçi',       'Bakery',             'Synthetic Bakery Supplier LLC', 1,    'PCS',0.45, 0.80,  80,   1, 40, 1.2,   3,  0.00, '2000000000073'),
('BRDWW',   'Whole Wheat Bread',              'Çörəkçi',       'Bakery',             'Synthetic Bakery Supplier LLC', 1,    'PCS',0.60, 1.10,  35,   2, 12, 1.3,   3,  0.00, '2000000000080'),
('CROIS',   'Butter Croissant',               'Çörəkçi',       'Bakery',             'Synthetic Bakery Supplier LLC', 1,    'PCS',0.45, 0.90,  12,  -1, 10, 1.4,   3,  0.00, '2000000000097'),
('ULKGOF',  'Ülker Chocolate Wafer 36g',      'Ülker',         'Confectionery',      'Synthetic FMCG Distributor LLC',36,   'G',  0.35, 0.60, 200, 150, 25, 1.1, 270, -0.10, '2000000000103'),
('ETIKAR',  'ETİ Karam Biscuits 50g',         'ETİ',           'Confectionery',      'Synthetic FMCG Distributor LLC',50,   'G',  0.40, 0.70, 150, 120, 20, 1.1, 240, -0.10, '2000000000110'),
('KITKAT',  'KitKat 4 Finger 41.5g',          'KitKat',        'Confectionery',      'Synthetic FMCG Distributor LLC',41.5, 'G',  0.70, 1.20,  90, 200, 10, 1.1, 300, -0.10, '2000000000127'),
('COKE1L',  'Coca-Cola 1L',                   'Coca-Cola',     'Beverages',          'Synthetic FMCG Distributor LLC',1,    'L',  1.00, 1.70, 120, 180, 18, 1.3, 270,  0.20, '2000000000134'),
('PEPSI1L', 'Pepsi 1L',                       'Pepsi',         'Beverages',          'Synthetic FMCG Distributor LLC',1,    'L',  0.95, 1.60,  80, 170, 10, 1.3, 270,  0.20, '2000000000141'),
('APJ1L',   'Apple Juice 1L',                 'Bağ Meyvə',     'Beverages',          'Synthetic FMCG Distributor LLC',1,    'L',  1.40, 2.40,  50,  20,  8, 1.5, 120,  0.25, '2000000000158'),
('ORJ1L',   'Fresh Orange Juice 1L',          'Bağ Meyvə',     'Beverages',          'Synthetic FMCG Distributor LLC',1,    'L',  1.70, 2.90,  25,   4,  6, 1.6,  10,  0.25, '2000000000165'),
('STBFRP',  'Starbucks Frappuccino 250ml',    'Starbucks',     'Beverages',          'Synthetic FMCG Distributor LLC',250,  'ML', 1.40, 2.60,  36,  60,  4, 1.4, 180,  0.15, '2000000000172'),
('CHKBR',   'Chicken Breast 1kg',             'Ət Evi',        'Meat & Poultry',     'Synthetic Fresh Produce LLC',   1,    'KG', 6.00, 8.50,  20,   2,  6, 1.4,   5,  0.00, '2000000000189'),
('TOM1KG',  'Tomatoes 1kg',                   'Yaşıl Tarla',   'Fruit & Vegetables', 'Synthetic Fresh Produce LLC',   1,    'KG', 1.20, 2.20,  70,   4, 25, 1.3,   7,  0.20, '2000000000196'),
('BAN1KG',  'Bananas 1kg',                    'Yaşıl Tarla',   'Fruit & Vegetables', 'Synthetic Fresh Produce LLC',   1,    'KG', 1.80, 2.80,  40,   3, 15, 1.2,   6,  0.00, '2000000000202'),
('ICECR',   'Vanilla Ice Cream 500g',         'Şaxta',         'Frozen',             'Synthetic FMCG Distributor LLC',500,  'G',  1.40, 2.50,  60,  90,  8, 1.2, 180,  0.60, '2000000000219'),
('SPAG500', 'Spaghetti 500g',                 'Dənli',         'Pantry',             'Synthetic FMCG Distributor LLC',500,  'G',  0.80, 1.40, 100, 300, 12, 0.9, 540,  0.00, '2000000000226'),
('CRFPEN',  'Carrefour Classic Penne 500g',   'Carrefour',     'Pantry',             'Synthetic FMCG Distributor LLC',500,  'G',  0.70, 1.30,  50, 280,  5, 0.9, 540,  0.00, '2000000000233'),
('LAYS90',  'Lay''s Classic Chips 90g',       'Lay''s',        'Snacks',             'Synthetic FMCG Distributor LLC',90,   'G',  0.90, 1.50,  70, 110, 11, 1.2, 180,  0.05, '2000000000240'),
-- Brand field left empty on purpose: the matcher only finds "Doritos" in the product name -> UNDER_REVIEW
('DORNAC',  'Doritos Nacho Cheese 100g',      NULL,            'Snacks',             'Synthetic FMCG Distributor LLC',100,  'G',  1.00, 1.70,  40, 100,  6, 1.2, 180,  0.05, '2000000000257');

INSERT INTO brands (name, normalized_name)
SELECT DISTINCT brand, market_normalize(brand) FROM demo_products WHERE brand IS NOT NULL
ON CONFLICT (normalized_name) DO NOTHING;

INSERT INTO products (name, normalized_name, brand_id, category_id, supplier_id, barcode, description,
                      package_size, unit, cost_price, original_price, current_price,
                      expiration_date, is_synthetic)
SELECT d.name, market_normalize(d.name), b.id, c.id, s.id, d.barcode,
       'SYNTHETIC DEMO PRODUCT (' || d.sku || ')', d.size, d.unit, d.cost, d.price, d.price,
       CURRENT_DATE + d.exp_offset, TRUE
FROM demo_products d
         JOIN categories c ON c.name = d.category
         JOIN suppliers s ON s.name = d.supplier
         LEFT JOIN brands b ON b.normalized_name = market_normalize(d.brand);

INSERT INTO inventory (product_id, quantity, reorder_level, location)
SELECT p.id, d.stock, GREATEST(5, round(d.base_daily * 1.5)::int), 'Main hall'
FROM demo_products d JOIN products p ON p.barcode = d.barcode;

INSERT INTO inventory_transactions (product_id, type, quantity_change, quantity_before, quantity_after,
                                    unit_cost, reference, note, is_synthetic, created_at)
SELECT p.id, 'INCOMING', d.stock, 0, d.stock, d.cost, 'DEMO-OPENING', 'Synthetic opening stock', TRUE,
       now() - INTERVAL '1 day'
FROM demo_products d JOIN products p ON p.barcode = d.barcode;

-- ---------------------------------------------------------------------
-- 365 days of synthetic daily sales per product.
-- Demand = base x weekday effect x season x holiday x price effect x noise
--   price effect = (1 - discount)^(-elasticity)  (constant-elasticity demand)
-- Batches follow the shelf-life cycle; near-expiry batches sometimes got discounts,
-- which gives the ML model real price variation to learn from.
-- ---------------------------------------------------------------------
INSERT INTO historical_sales (product_id, sale_date, quantity_sold, avg_selling_price, original_price,
                              discount_pct, revenue, stock_before, stock_after, days_to_expiry, is_synthetic)
SELECT p.id, g.day, q.qty,
       round(d.price * (1 - dd.disc / 100.0), 2), d.price, dd.disc,
       round(q.qty * round(d.price * (1 - dd.disc / 100.0), 2), 2),
       q.qty + st.leftover, st.leftover, e.dte, TRUE
FROM demo_products d
         JOIN products p ON p.barcode = d.barcode
         CROSS JOIN LATERAL (SELECT gs::date AS day
                             FROM generate_series((CURRENT_DATE - 365)::timestamp, (CURRENT_DATE - 1)::timestamp, INTERVAL '1 day') gs) g
         CROSS JOIN LATERAL (SELECT (d.shelf_life - 1) - ((g.day - (CURRENT_DATE - 365)) % d.shelf_life) AS dte) e
         CROSS JOIN LATERAL (SELECT CASE
                                        WHEN d.shelf_life <= 30 AND e.dte <= 1 AND random() < 0.65
                                            THEN (ARRAY [10, 20, 30])[1 + floor(random() * 3)::int]
                                        WHEN d.shelf_life <= 30 AND e.dte = 2 AND random() < 0.30 THEN 10
                                        WHEN random() < 0.03 THEN 15 -- occasional promotion
                                        ELSE 0 END::numeric AS disc) dd
         CROSS JOIN LATERAL (SELECT CASE extract(isodow FROM g.day)
                                        WHEN 5 THEN 1.10 WHEN 6 THEN 1.30 WHEN 7 THEN 1.20 ELSE 0.93 END AS dow,
                                    1 + d.season_amp * sin(2 * pi() * (extract(doy FROM g.day) - 80) / 365.0) AS season,
                                    CASE WHEN to_char(g.day, 'MM-DD') IN
                                              ('01-01', '01-02', '03-08', '03-20', '03-21', '03-22', '03-23',
                                               '05-09', '05-28', '06-15', '06-26', '11-08', '11-09', '12-31')
                                             THEN 1.35 ELSE 1 END AS holiday) f
         CROSS JOIN LATERAL (SELECT GREATEST(0, round(d.base_daily * f.dow * f.season * f.holiday
                                                          * power(1 - dd.disc / 100.0, -d.elasticity)
                                                          * (0.70 + random() * 0.60)))::int AS qty) q
         CROSS JOIN LATERAL (SELECT GREATEST(0, round(d.base_daily * (e.dte + 1) * 0.25 * random()))::int AS leftover) st;

-- Synthetic expired write-offs (declining over the year, to illustrate waste reduction).
INSERT INTO inventory_transactions (product_id, type, quantity_change, quantity_before, quantity_after,
                                    unit_cost, reference, note, is_synthetic, created_at)
SELECT p.id, 'EXPIRED_WRITEOFF', -w.qty, w.qty, 0, d.cost, 'DEMO-WRITEOFF',
       'Synthetic historical write-off', TRUE, w.ts
FROM demo_products d
         JOIN products p ON p.barcode = d.barcode
         CROSS JOIN LATERAL (SELECT (now() - make_interval(days => 30 * m + 5)) AS ts,
                                    GREATEST(1, round(d.base_daily * (0.4 + m * 0.12) * (0.6 + random() * 0.8)))::int AS qty
                             FROM generate_series(0, 11) m) w
WHERE d.shelf_life <= 30;

-- Historical price changes for the price-history view.
INSERT INTO price_history (product_id, old_price, new_price, discount_pct, reason, changed_at)
SELECT p.id, p.original_price, p.original_price, 0, 'RESET', now() - INTERVAL '2 days'
FROM products p WHERE p.is_synthetic;
