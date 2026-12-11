-- V5 (FreshMart): permissions, nested categories, inventory batches, unified group discounts,
-- boycott / product status history, export history, Power BI analytics model.
-- Existing data is preserved: every product's current stock becomes its first inventory batch.

-- ===================================================================== 1) roles + permissions
ALTER TABLE roles DROP CONSTRAINT IF EXISTS roles_name_check;
ALTER TABLE roles ALTER COLUMN name TYPE VARCHAR(30);
INSERT INTO roles (name, description) VALUES
 ('SUPER_ADMIN', 'Everything, including full-database import and security settings'),
 ('INVENTORY_MANAGER', 'Products, categories, stock, discounts, imports and reports'),
 ('ANALYST', 'Read everything, reports, analytics and exports'),
 ('READ_ONLY', 'Read-only access')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE permissions (
    code        VARCHAR(40) PRIMARY KEY,
    description VARCHAR(200) NOT NULL
);
CREATE TABLE role_permissions (
    role_id         SMALLINT    NOT NULL REFERENCES roles (id) ON DELETE CASCADE,
    permission_code VARCHAR(40) NOT NULL REFERENCES permissions (code) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_code)
);

INSERT INTO permissions (code, description) VALUES
 ('catalog.read', 'View products, categories, stock, discounts, boycott data'),
 ('products.write', 'Create and edit products'),
 ('products.delete', 'Delete products'),
 ('categories.write', 'Create, edit and delete categories'),
 ('inventory.write', 'Receive, adjust and write off stock'),
 ('sales.write', 'Record sales'),
 ('discounts.manage', 'Run the discount engine, edit discount groups and rules, approve AI prices'),
 ('boycott.manage', 'Edit the boycott database and product boycott status'),
 ('import.data', 'Import Excel / CSV / product and category SQL files'),
 ('export.data', 'Export Excel / CSV / SQL files and reports'),
 ('database.export', 'Export the full database SQL'),
 ('database.import', 'Import a full database SQL file'),
 ('reports.read', 'Reports, statistics and Power BI analytics'),
 ('settings.write', 'Change business settings'),
 ('powerbi.manage', 'View Power BI configuration status'),
 ('ml.train', 'Train the demand model'),
 ('users.manage', 'Manage user accounts and roles'),
 ('audit.read', 'Read the audit log'),
 ('security.manage', 'Change security settings');

-- SUPER_ADMIN and ADMIN: everything (ADMIN cannot import a full database or change security settings)
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code FROM roles r CROSS JOIN permissions p
WHERE r.name = 'SUPER_ADMIN' OR (r.name = 'ADMIN' AND p.code NOT IN ('database.import', 'security.manage'));
-- MANAGER / STAFF (earlier versions): same business functions as an inventory manager
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code FROM roles r CROSS JOIN permissions p
WHERE r.name IN ('INVENTORY_MANAGER', 'MANAGER', 'STAFF') AND p.code IN
 ('catalog.read', 'products.write', 'products.delete', 'categories.write', 'inventory.write', 'sales.write',
  'discounts.manage', 'boycott.manage', 'import.data', 'export.data', 'reports.read', 'settings.write', 'ml.train');
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code FROM roles r CROSS JOIN permissions p
WHERE r.name = 'ANALYST' AND p.code IN ('catalog.read', 'reports.read', 'export.data', 'powerbi.manage');
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, 'catalog.read' FROM roles r WHERE r.name = 'READ_ONLY';
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, 'reports.read' FROM roles r WHERE r.name = 'READ_ONLY';

-- the first administrator becomes SUPER_ADMIN so somebody can always manage security
UPDATE users SET role_id = (SELECT id FROM roles WHERE name = 'SUPER_ADMIN')
WHERE id = (SELECT min(u.id) FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'ADMIN');

-- ===================================================================== 2) nested categories
ALTER TABLE categories ADD COLUMN parent_id   BIGINT REFERENCES categories (id) ON DELETE RESTRICT;
ALTER TABLE categories ADD COLUMN description TEXT;
ALTER TABLE categories ADD COLUMN description_az TEXT;
ALTER TABLE categories ADD COLUMN image_url   VARCHAR(500);
ALTER TABLE categories ADD COLUMN sort_order  INTEGER NOT NULL DEFAULT 0;
ALTER TABLE categories ADD COLUMN updated_at  TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE categories ADD CONSTRAINT categories_not_own_parent CHECK (parent_id IS NULL OR parent_id <> id);
CREATE INDEX idx_categories_parent ON categories (parent_id);
-- products.category_id already references categories without cascade: deleting a used category fails safely.

-- ===================================================================== 3) inventory batches
CREATE TABLE inventory_batches (
    id                 BIGSERIAL PRIMARY KEY,
    product_id         BIGINT      NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    batch_code         VARCHAR(40) NOT NULL,
    quantity_initial   INTEGER     NOT NULL CHECK (quantity_initial >= 0),
    quantity_remaining INTEGER     NOT NULL CHECK (quantity_remaining >= 0),
    expiration_date    DATE,
    purchase_date      DATE        NOT NULL DEFAULT CURRENT_DATE,
    unit_cost          NUMERIC(12, 2) CHECK (unit_cost IS NULL OR unit_cost >= 0),
    supplier_id        BIGINT REFERENCES suppliers (id) ON DELETE SET NULL,
    reference          VARCHAR(100),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (quantity_remaining <= quantity_initial),
    UNIQUE (product_id, batch_code)
);
CREATE INDEX idx_batches_product_exp ON inventory_batches (product_id, expiration_date) WHERE quantity_remaining > 0;
CREATE INDEX idx_batches_exp ON inventory_batches (expiration_date) WHERE quantity_remaining > 0;
ALTER TABLE inventory_transactions ADD COLUMN batch_id BIGINT REFERENCES inventory_batches (id) ON DELETE SET NULL;

-- every existing stock becomes its opening batch
INSERT INTO inventory_batches (product_id, batch_code, quantity_initial, quantity_remaining, expiration_date, purchase_date,
                               unit_cost, supplier_id, reference)
SELECT p.id, 'OPEN-' || p.id, i.quantity, i.quantity, p.expiration_date, CURRENT_DATE, p.cost_price, p.supplier_id, 'OPENING'
FROM products p JOIN inventory i ON i.product_id = p.id WHERE i.quantity > 0;

-- ===================================================================== 4) unified group discounts
CREATE TABLE discount_rules (
    id           SERIAL PRIMARY KEY,
    min_days     INTEGER       NOT NULL CHECK (min_days >= 0),
    max_days     INTEGER       CHECK (max_days IS NULL OR max_days >= min_days),
    discount_pct NUMERIC(5, 2) NOT NULL CHECK (discount_pct >= 0 AND discount_pct < 100),
    UNIQUE (min_days)
);
-- default tiers (days left until the nearest eligible expiration date of the group)
INSERT INTO discount_rules (min_days, max_days, discount_pct) VALUES
 (0, 1, 30), (2, 3, 20), (4, 6, 15), (7, 9, 10), (10, NULL, 5);

CREATE TABLE discount_groups (
    id                 BIGSERIAL PRIMARY KEY,
    name               VARCHAR(100) NOT NULL UNIQUE,
    name_az            VARCHAR(100) NOT NULL,
    category_id        BIGINT UNIQUE REFERENCES categories (id) ON DELETE SET NULL,
    active             BOOLEAN      NOT NULL DEFAULT TRUE,
    stock_adjustment   BOOLEAN      NOT NULL DEFAULT TRUE,
    description        TEXT,
    current_pct        NUMERIC(5, 2) NOT NULL DEFAULT 0,
    nearest_expiration DATE,
    decision_json      TEXT,
    decided_at         TIMESTAMPTZ,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now()
);
-- one group per perishable top-level category to start with (editable later)
INSERT INTO discount_groups (name, name_az, category_id)
SELECT c.name, c.name_az, c.id FROM categories c WHERE c.parent_id IS NULL AND c.perishable;

ALTER TABLE products ADD COLUMN discount_group_id BIGINT REFERENCES discount_groups (id) ON DELETE SET NULL;
ALTER TABLE products ADD COLUMN price_source VARCHAR(10) NOT NULL DEFAULT 'MANUAL'
    CHECK (price_source IN ('MANUAL', 'GROUP', 'AI', 'IMPORT'));
CREATE INDEX idx_products_discount_group ON products (discount_group_id);

CREATE TABLE discount_runs (
    id          BIGSERIAL PRIMARY KEY,
    started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    trigger     VARCHAR(30) NOT NULL,           -- SCHEDULE | MANUAL | PRODUCT_CHANGE | SETTINGS
    groups      INTEGER     NOT NULL DEFAULT 0,
    changed     INTEGER     NOT NULL DEFAULT 0,
    user_id     BIGINT REFERENCES users (id) ON DELETE SET NULL,
    summary     TEXT
);
CREATE TABLE discount_history (
    id         BIGSERIAL PRIMARY KEY,
    run_id     BIGINT REFERENCES discount_runs (id) ON DELETE SET NULL,
    group_id   BIGINT REFERENCES discount_groups (id) ON DELETE SET NULL,
    product_id BIGINT REFERENCES products (id) ON DELETE CASCADE,
    old_pct    NUMERIC(5, 2) NOT NULL,
    new_pct    NUMERIC(5, 2) NOT NULL,
    old_price  NUMERIC(12, 2),
    new_price  NUMERIC(12, 2),
    reason     VARCHAR(300) NOT NULL,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_discount_history_group ON discount_history (group_id, created_at DESC);
CREATE INDEX idx_discount_history_product ON discount_history (product_id, created_at DESC);

INSERT INTO app_settings (setting_key, setting_value, description) VALUES
 ('discount.engine_enabled', 'true', 'Apply unified group discounts automatically'),
 ('discount.window_days', '14', 'Only stock expiring within this many days takes part in group discounts'),
 ('discount.stock_adjust_pct', '5', 'Extra group discount (percentage points) when the group is overstocked'),
 ('discount.overstock_ratio', '1.5', 'Overstocked = group stock > ratio x expected sales until the nearest expiry'),
 ('discount.max_pct', '50', 'Upper limit of any group discount'),
 ('general.store_name', 'FreshMart', 'Store name shown in the application'),
 ('general.currency', 'AZN', 'Currency code used for prices'),
 ('inventory.default_reorder_level', '10', 'Minimum stock threshold for new products')
ON CONFLICT (setting_key) DO NOTHING;

-- ===================================================================== 5) histories
CREATE TABLE boycott_status_history (
    id         BIGSERIAL PRIMARY KEY,
    product_id BIGINT      NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    old_status VARCHAR(20),
    new_status VARCHAR(20) NOT NULL,
    reason     VARCHAR(600),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_boycott_history_product ON boycott_status_history (product_id, created_at DESC);

CREATE FUNCTION trg_boycott_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' OR NEW.boycott_status IS DISTINCT FROM OLD.boycott_status THEN
        INSERT INTO boycott_status_history (product_id, old_status, new_status, reason)
        VALUES (NEW.id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.boycott_status END, NEW.boycott_status,
                COALESCE(NEW.boycott_override, NEW.boycott_match_reason));
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER products_boycott_history AFTER INSERT OR UPDATE OF boycott_status ON products
    FOR EACH ROW EXECUTE FUNCTION trg_boycott_history();
INSERT INTO boycott_status_history (product_id, old_status, new_status, reason)
SELECT id, NULL, boycott_status, 'Initial status' FROM products;

CREATE TABLE product_status_history (
    id         BIGSERIAL PRIMARY KEY,
    product_id BIGINT      NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    batch_id   BIGINT REFERENCES inventory_batches (id) ON DELETE SET NULL,
    status     VARCHAR(20) NOT NULL,          -- EXPIRED | WRITTEN_OFF | SELLABLE
    note       VARCHAR(300),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (batch_id, status)
);

CREATE TABLE export_history (
    id          BIGSERIAL PRIMARY KEY,
    export_type VARCHAR(40) NOT NULL,
    format      VARCHAR(10) NOT NULL,
    row_count   INTEGER     NOT NULL DEFAULT 0,
    filters     TEXT,
    user_id     BIGINT REFERENCES users (id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ===================================================================== 6) Power BI analytics model (star schema views)
CREATE VIEW dim_category AS
SELECT c.id AS category_key, c.name, c.name_az, c.parent_id AS parent_key, pc.name AS parent_name,
       COALESCE(pc.name, c.name) AS top_category, c.perishable
FROM categories c LEFT JOIN categories pc ON pc.id = c.parent_id;

CREATE VIEW dim_discount_group AS
SELECT g.id AS discount_group_key, g.name, g.name_az, g.active, g.current_pct, g.nearest_expiration FROM discount_groups g;

CREATE VIEW dim_boycott_status AS
SELECT s AS boycott_status, s IN ('RESTRICTED', 'FLAGGED') AS is_boycott
FROM unnest(ARRAY['CLEAR', 'FLAGGED', 'UNDER_REVIEW', 'RESTRICTED']) AS s;

CREATE VIEW dim_product AS
SELECT p.id AS product_key, p.name, p.barcode, p.category_id AS category_key,
       COALESCE(p.discount_group_id, g.id) AS discount_group_key, p.boycott_status, b.name AS brand,
       p.cost_price, p.original_price, p.current_price, p.active, p.is_synthetic
FROM products p LEFT JOIN brands b ON b.id = p.brand_id
LEFT JOIN discount_groups g ON g.category_id = (SELECT COALESCE(c.parent_id, c.id) FROM categories c WHERE c.id = p.category_id);

CREATE VIEW dim_date AS
SELECT d::date AS date_key, EXTRACT(YEAR FROM d)::int AS year, EXTRACT(QUARTER FROM d)::int AS quarter,
       EXTRACT(MONTH FROM d)::int AS month, to_char(d, 'YYYY-MM') AS year_month, EXTRACT(ISODOW FROM d)::int AS weekday,
       EXTRACT(ISODOW FROM d) >= 6 AS is_weekend, to_char(d, 'IYYY-"W"IW') AS iso_week
FROM generate_series(CURRENT_DATE - INTERVAL '3 years', CURRENT_DATE + INTERVAL '1 year', INTERVAL '1 day') d;

CREATE VIEW fact_inventory AS
SELECT b.id AS batch_key, b.product_id AS product_key, b.quantity_remaining AS units,
       round(b.quantity_remaining * COALESCE(b.unit_cost, p.cost_price), 2) AS cost_value,
       round(b.quantity_remaining * p.current_price, 2) AS retail_value, b.expiration_date, b.purchase_date,
       CASE WHEN b.expiration_date < CURRENT_DATE THEN 'EXPIRED' ELSE 'SELLABLE' END AS batch_status
FROM inventory_batches b JOIN products p ON p.id = b.product_id WHERE b.quantity_remaining > 0;

CREATE VIEW fact_expiration AS
SELECT b.id AS batch_key, b.product_id AS product_key, b.expiration_date AS date_key, b.quantity_remaining AS units,
       (b.expiration_date - CURRENT_DATE) AS days_left,
       CASE WHEN b.expiration_date < CURRENT_DATE THEN 'expired' WHEN b.expiration_date <= CURRENT_DATE + 1 THEN '1d'
            WHEN b.expiration_date <= CURRENT_DATE + 3 THEN '3d' WHEN b.expiration_date <= CURRENT_DATE + 7 THEN '7d'
            WHEN b.expiration_date <= CURRENT_DATE + 30 THEN '30d' ELSE 'later' END AS bucket,
       round(b.quantity_remaining * COALESCE(b.unit_cost, p.cost_price), 2) AS cost_at_risk
FROM inventory_batches b JOIN products p ON p.id = b.product_id
WHERE b.quantity_remaining > 0 AND b.expiration_date IS NOT NULL;

CREATE VIEW fact_discount AS
SELECT h.id AS discount_key, h.created_at::date AS date_key, h.group_id AS discount_group_key, h.product_id AS product_key,
       h.old_pct, h.new_pct, h.old_price, h.new_price, h.reason
FROM discount_history h;

CREATE VIEW fact_sales AS
SELECT h.sale_date AS date_key, h.product_id AS product_key, h.quantity_sold AS units, h.revenue,
       round(h.quantity_sold * COALESCE(h.unit_cost, p.cost_price), 2) AS cost,
       round(h.revenue - h.quantity_sold * COALESCE(h.unit_cost, p.cost_price), 2) AS profit,
       h.discount_pct, (h.discount_pct > 0) AS discounted, h.is_synthetic
FROM historical_sales h JOIN products p ON p.id = h.product_id;

-- ===================================================================== 7) widen check constraints
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN
 ('EXPIRING_SOON', 'EXPIRING_TOMORROW', 'CRITICAL_STOCK', 'OUT_OF_STOCK', 'EXPIRED', 'NEW_RECOMMENDATION', 'BOYCOTT_UPDATE',
  'BOYCOTT_REVIEW', 'IMPORT_ERROR', 'IMPORT_SUCCESS', 'COMPETITOR_PRICE_CHANGE', 'DISCOUNT_CHANGED', 'DATABASE_ERROR',
  'POWERBI_ERROR'));
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_target_role_check;
ALTER TABLE notifications ALTER COLUMN target_role TYPE VARCHAR(30);
ALTER TABLE price_history DROP CONSTRAINT IF EXISTS price_history_reason_check;
ALTER TABLE price_history ADD CONSTRAINT price_history_reason_check CHECK (reason IN
 ('RECOMMENDATION', 'MANUAL', 'IMPORT', 'RESET', 'EXPIRED', 'GROUP_DISCOUNT', 'BOYCOTT'));
