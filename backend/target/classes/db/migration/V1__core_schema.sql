-- =====================================================================
-- Market AI - core schema (PostgreSQL 14+)
-- Managed by Flyway. Never edit an applied migration; add a new one.
-- =====================================================================

-- ---------- Security ----------
CREATE TABLE roles (
    id          SMALLSERIAL PRIMARY KEY,
    name        VARCHAR(20) NOT NULL UNIQUE CHECK (name IN ('ADMIN', 'MANAGER', 'STAFF')),
    description VARCHAR(200)
);

CREATE TABLE users (
    id                 BIGSERIAL PRIMARY KEY,
    email              VARCHAR(255) NOT NULL UNIQUE,
    password_hash      VARCHAR(100) NOT NULL,
    full_name          VARCHAR(150) NOT NULL,
    role_id            SMALLINT     NOT NULL REFERENCES roles (id),
    enabled            BOOLEAN      NOT NULL DEFAULT TRUE,
    preferred_language VARCHAR(2)   NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'az')),
    token_version      INTEGER      NOT NULL DEFAULT 0,
    failed_logins      INTEGER      NOT NULL DEFAULT 0,
    locked_until       TIMESTAMPTZ,
    last_login_at      TIMESTAMPTZ,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_users_role ON users (role_id);

CREATE TABLE password_reset_tokens (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT       NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash VARCHAR(128) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ  NOT NULL,
    used_at    TIMESTAMPTZ,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_prt_user ON password_reset_tokens (user_id);

-- ---------- Catalogue ----------
CREATE TABLE categories (
    id                 BIGSERIAL PRIMARY KEY,
    name               VARCHAR(100) NOT NULL UNIQUE,
    name_az            VARCHAR(100) NOT NULL,
    perishable         BOOLEAN      NOT NULL DEFAULT TRUE,
    default_elasticity NUMERIC(5, 2) NOT NULL DEFAULT 1.50 CHECK (default_elasticity >= 0),
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE brands (
    id              BIGSERIAL PRIMARY KEY,
    name            VARCHAR(150) NOT NULL,
    normalized_name VARCHAR(150) NOT NULL UNIQUE,
    parent_company  VARCHAR(200),
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE suppliers (
    id            BIGSERIAL PRIMARY KEY,
    name          VARCHAR(200) NOT NULL UNIQUE,
    contact_email VARCHAR(255),
    phone         VARCHAR(40),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE products (
    id                   BIGSERIAL PRIMARY KEY,
    name                 VARCHAR(200)   NOT NULL,
    normalized_name      VARCHAR(200)   NOT NULL,
    brand_id             BIGINT REFERENCES brands (id) ON DELETE SET NULL,
    category_id          BIGINT         NOT NULL REFERENCES categories (id),
    supplier_id          BIGINT REFERENCES suppliers (id) ON DELETE SET NULL,
    barcode              VARCHAR(32) UNIQUE,
    description          TEXT,
    package_size         NUMERIC(10, 3) CHECK (package_size IS NULL OR package_size > 0),
    unit                 VARCHAR(4)     NOT NULL DEFAULT 'PCS' CHECK (unit IN ('PCS', 'KG', 'G', 'L', 'ML')),
    cost_price           NUMERIC(12, 2) NOT NULL CHECK (cost_price >= 0),
    original_price       NUMERIC(12, 2) NOT NULL CHECK (original_price > 0),
    current_price        NUMERIC(12, 2) NOT NULL CHECK (current_price > 0),
    min_price            NUMERIC(12, 2) CHECK (min_price IS NULL OR min_price >= 0),
    expiration_date      DATE,
    image_url            VARCHAR(500),
    -- Boycott evaluation result (computed by the backend BoycottMatchingService)
    boycott_status       VARCHAR(20)    NOT NULL DEFAULT 'CLEAR'
        CHECK (boycott_status IN ('CLEAR', 'FLAGGED', 'UNDER_REVIEW', 'RESTRICTED')),
    boycott_brand_id     BIGINT,
    boycott_match_type   VARCHAR(30),
    boycott_match_reason VARCHAR(600),
    boycott_override     VARCHAR(20) CHECK (boycott_override IN ('FORCE_RESTRICTED', 'FORCE_CLEAR')),
    active               BOOLEAN        NOT NULL DEFAULT TRUE,
    is_synthetic         BOOLEAN        NOT NULL DEFAULT FALSE,
    created_by           BIGINT REFERENCES users (id) ON DELETE SET NULL,
    created_at           TIMESTAMPTZ    NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ    NOT NULL DEFAULT now()
);
CREATE INDEX idx_products_category ON products (category_id);
CREATE INDEX idx_products_brand ON products (brand_id);
CREATE INDEX idx_products_expiration ON products (expiration_date);
CREATE INDEX idx_products_normalized_name ON products (normalized_name);
CREATE INDEX idx_products_boycott_status ON products (boycott_status);

-- ---------- Inventory ----------
CREATE TABLE inventory (
    id            BIGSERIAL PRIMARY KEY,
    product_id    BIGINT      NOT NULL UNIQUE REFERENCES products (id) ON DELETE CASCADE,
    quantity      INTEGER     NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    reorder_level INTEGER     NOT NULL DEFAULT 10 CHECK (reorder_level >= 0),
    location      VARCHAR(100),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE inventory_transactions (
    id              BIGSERIAL PRIMARY KEY,
    product_id      BIGINT      NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    type            VARCHAR(20) NOT NULL
        CHECK (type IN ('INCOMING', 'SALE', 'ADJUSTMENT', 'EXPIRED_WRITEOFF', 'RETURN', 'IMPORT')),
    quantity_change INTEGER     NOT NULL,
    quantity_before INTEGER     NOT NULL CHECK (quantity_before >= 0),
    quantity_after  INTEGER     NOT NULL CHECK (quantity_after >= 0),
    unit_cost       NUMERIC(12, 2),
    reference       VARCHAR(100),
    note            VARCHAR(500),
    user_id         BIGINT REFERENCES users (id) ON DELETE SET NULL,
    is_synthetic    BOOLEAN     NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_inv_tx_balance CHECK (quantity_before + quantity_change = quantity_after)
);
CREATE INDEX idx_inv_tx_product_created ON inventory_transactions (product_id, created_at DESC);
CREATE INDEX idx_inv_tx_type_created ON inventory_transactions (type, created_at);

-- ---------- Sales ----------
CREATE TABLE sales (
    id           BIGSERIAL PRIMARY KEY,
    sale_number  VARCHAR(40)    NOT NULL UNIQUE,
    sold_at      TIMESTAMPTZ    NOT NULL DEFAULT now(),
    total_amount NUMERIC(14, 2) NOT NULL CHECK (total_amount >= 0),
    user_id      BIGINT REFERENCES users (id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ    NOT NULL DEFAULT now()
);
CREATE INDEX idx_sales_sold_at ON sales (sold_at);

CREATE TABLE sale_items (
    id             BIGSERIAL PRIMARY KEY,
    sale_id        BIGINT         NOT NULL REFERENCES sales (id) ON DELETE CASCADE,
    product_id     BIGINT         NOT NULL REFERENCES products (id),
    quantity       INTEGER        NOT NULL CHECK (quantity > 0),
    unit_price     NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
    original_price NUMERIC(12, 2) NOT NULL CHECK (original_price > 0),
    discount_pct   NUMERIC(5, 2)  NOT NULL DEFAULT 0 CHECK (discount_pct BETWEEN 0 AND 100),
    line_total     NUMERIC(14, 2) NOT NULL CHECK (line_total >= 0),
    stock_before   INTEGER        NOT NULL,
    stock_after    INTEGER        NOT NULL CHECK (stock_after >= 0)
);
CREATE INDEX idx_sale_items_sale ON sale_items (sale_id);
CREATE INDEX idx_sale_items_product ON sale_items (product_id);

-- Daily aggregate per product: the training data for the ML service.
CREATE TABLE historical_sales (
    id                BIGSERIAL PRIMARY KEY,
    product_id        BIGINT         NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    sale_date         DATE           NOT NULL,
    quantity_sold     INTEGER        NOT NULL CHECK (quantity_sold >= 0),
    avg_selling_price NUMERIC(12, 2) NOT NULL CHECK (avg_selling_price >= 0),
    original_price    NUMERIC(12, 2) NOT NULL CHECK (original_price > 0),
    discount_pct      NUMERIC(5, 2)  NOT NULL DEFAULT 0 CHECK (discount_pct BETWEEN 0 AND 100),
    revenue           NUMERIC(14, 2) NOT NULL CHECK (revenue >= 0),
    stock_before      INTEGER CHECK (stock_before >= 0),
    stock_after       INTEGER CHECK (stock_after >= 0),
    days_to_expiry    INTEGER,
    is_synthetic      BOOLEAN        NOT NULL DEFAULT FALSE,
    CONSTRAINT uq_hist_product_date UNIQUE (product_id, sale_date)
);
CREATE INDEX idx_hist_sales_date ON historical_sales (sale_date);

-- ---------- Settings ----------
CREATE TABLE app_settings (
    setting_key   VARCHAR(80) PRIMARY KEY,
    setting_value TEXT        NOT NULL,
    description   VARCHAR(300),
    updated_by    BIGINT REFERENCES users (id) ON DELETE SET NULL,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Boycott database ----------
CREATE TABLE boycott_sources (
    id             BIGSERIAL PRIMARY KEY,
    title          VARCHAR(300) NOT NULL,
    url            VARCHAR(600) NOT NULL UNIQUE,
    publisher      VARCHAR(200) NOT NULL,
    source_type    VARCHAR(30)  NOT NULL CHECK (source_type IN
        ('OFFICIAL_BDS', 'CAMPAIGN_PUBLICATION', 'INDEPENDENT_DATABASE', 'NEWS_REPORT',
         'COMPANY_STATEMENT', 'CORPORATE_RECORD', 'COMMUNITY', 'OTHER')),
    published_date DATE,
    accessed_date  DATE         NOT NULL,
    notes          TEXT,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE boycott_brands (
    id                  BIGSERIAL PRIMARY KEY,
    brand_name          VARCHAR(200) NOT NULL,
    normalized_name     VARCHAR(200) NOT NULL UNIQUE,
    parent_company      VARCHAR(200),
    category            VARCHAR(30)  NOT NULL CHECK (category IN
        ('BDS_PRIORITY', 'BDS_ORGANIC', 'PRESSURE_TARGET', 'GRASSROOTS', 'COMMUNITY_REPORTED', 'UNVERIFIED')),
    reason              TEXT         NOT NULL,
    evidence_note       TEXT,
    primary_source_id   BIGINT REFERENCES boycott_sources (id) ON DELETE SET NULL,
    verification_status VARCHAR(20)  NOT NULL DEFAULT 'PENDING_REVIEW'
        CHECK (verification_status IN ('VERIFIED', 'PENDING_REVIEW', 'DISPUTED', 'REJECTED')),
    active              BOOLEAN      NOT NULL DEFAULT TRUE,
    origin              VARCHAR(30)  NOT NULL DEFAULT 'MANUAL' CHECK (origin IN ('SEED', 'MANUAL', 'FEED')),
    date_verified       DATE,
    verified_by         BIGINT REFERENCES users (id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    last_updated        TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_boycott_brands_category ON boycott_brands (category);

ALTER TABLE products
    ADD CONSTRAINT fk_products_boycott_brand FOREIGN KEY (boycott_brand_id) REFERENCES boycott_brands (id) ON DELETE SET NULL;

CREATE TABLE boycott_brand_sources (
    boycott_brand_id BIGINT NOT NULL REFERENCES boycott_brands (id) ON DELETE CASCADE,
    source_id        BIGINT NOT NULL REFERENCES boycott_sources (id) ON DELETE CASCADE,
    PRIMARY KEY (boycott_brand_id, source_id)
);

-- Alternative spellings / transliterations (Ülker / Ulker, Coca Cola / Coke ...)
CREATE TABLE boycott_brand_aliases (
    id               BIGSERIAL PRIMARY KEY,
    boycott_brand_id BIGINT       NOT NULL REFERENCES boycott_brands (id) ON DELETE CASCADE,
    alias            VARCHAR(200) NOT NULL,
    normalized_alias VARCHAR(200) NOT NULL,
    CONSTRAINT uq_boycott_alias UNIQUE (boycott_brand_id, normalized_alias)
);
CREATE INDEX idx_boycott_alias_norm ON boycott_brand_aliases (normalized_alias);

-- Corporate structure: parents, subsidiaries, owned product brands.
CREATE TABLE boycott_brand_relationships (
    id                 BIGSERIAL PRIMARY KEY,
    boycott_brand_id   BIGINT       NOT NULL REFERENCES boycott_brands (id) ON DELETE CASCADE,
    related_name       VARCHAR(200) NOT NULL,
    normalized_related VARCHAR(200) NOT NULL,
    relationship_type  VARCHAR(20)  NOT NULL CHECK (relationship_type IN
        ('PARENT', 'SUBSIDIARY', 'OWNED_BRAND', 'FRANCHISEE', 'SHAREHOLDING')),
    source_id          BIGINT REFERENCES boycott_sources (id) ON DELETE SET NULL,
    notes              VARCHAR(500),
    CONSTRAINT uq_boycott_rel UNIQUE (boycott_brand_id, normalized_related, relationship_type)
);
CREATE INDEX idx_boycott_rel_norm ON boycott_brand_relationships (normalized_related);

-- GS1 company prefixes. Only filled when a reliable registry lookup is available.
CREATE TABLE boycott_barcode_prefixes (
    id               BIGSERIAL PRIMARY KEY,
    boycott_brand_id BIGINT      NOT NULL REFERENCES boycott_brands (id) ON DELETE CASCADE,
    prefix           VARCHAR(13) NOT NULL CHECK (prefix ~ '^[0-9]{6,13}$'),
    verified_source  VARCHAR(600) NOT NULL,
    CONSTRAINT uq_boycott_prefix UNIQUE (prefix)
);

-- Uncertain matches waiting for an administrator decision.
CREATE TABLE boycott_match_reviews (
    id               BIGSERIAL PRIMARY KEY,
    product_id       BIGINT       NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    boycott_brand_id BIGINT       NOT NULL REFERENCES boycott_brands (id) ON DELETE CASCADE,
    match_type       VARCHAR(30)  NOT NULL,
    confidence       NUMERIC(4, 3) NOT NULL CHECK (confidence BETWEEN 0 AND 1),
    matched_text     VARCHAR(300),
    status           VARCHAR(20)  NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'DISMISSED')),
    reviewed_by      BIGINT REFERENCES users (id) ON DELETE SET NULL,
    reviewed_at      TIMESTAMPTZ,
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_pending_review ON boycott_match_reviews (product_id, boycott_brand_id) WHERE status = 'PENDING';

-- ---------- Competitor prices ----------
CREATE TABLE competitor_prices (
    id              BIGSERIAL PRIMARY KEY,
    retailer_name   VARCHAR(150)   NOT NULL,
    product_name    VARCHAR(250)   NOT NULL,
    normalized_name VARCHAR(250)   NOT NULL,
    brand           VARCHAR(150),
    barcode         VARCHAR(32),
    product_id      BIGINT REFERENCES products (id) ON DELETE SET NULL,
    price           NUMERIC(12, 2) NOT NULL CHECK (price > 0),
    currency        VARCHAR(3)     NOT NULL DEFAULT 'AZN' CHECK (currency ~ '^[A-Z]{3}$'),
    package_size    NUMERIC(10, 3) CHECK (package_size IS NULL OR package_size > 0),
    unit            VARCHAR(4) CHECK (unit IN ('PCS', 'KG', 'G', 'L', 'ML')),
    unit_price      NUMERIC(12, 4),
    source_type     VARCHAR(20)    NOT NULL CHECK (source_type IN ('MANUAL_EXCEL', 'API', 'FEED', 'MANUAL_ENTRY')),
    source_ref      VARCHAR(600)   NOT NULL,
    last_checked_at TIMESTAMPTZ    NOT NULL,
    is_synthetic    BOOLEAN        NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ    NOT NULL DEFAULT now()
);
CREATE INDEX idx_comp_prices_product ON competitor_prices (product_id, last_checked_at DESC);
CREATE INDEX idx_comp_prices_retailer ON competitor_prices (retailer_name);

-- ---------- ML ----------
CREATE TABLE ml_model_runs (
    id            BIGSERIAL PRIMARY KEY,
    model_version VARCHAR(60)  NOT NULL UNIQUE,
    best_model    VARCHAR(60)  NOT NULL,
    trained_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    train_rows    INTEGER      NOT NULL,
    test_rows     INTEGER      NOT NULL,
    mae           NUMERIC(12, 4),
    rmse          NUMERIC(12, 4),
    mape          NUMERIC(12, 4),
    metrics_json  TEXT         NOT NULL,
    data_note     VARCHAR(500) NOT NULL,
    is_active     BOOLEAN      NOT NULL DEFAULT TRUE
);

CREATE TABLE ml_predictions (
    id                    BIGSERIAL PRIMARY KEY,
    product_id            BIGINT         NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    prediction_date       DATE           NOT NULL,
    horizon_days          INTEGER        NOT NULL CHECK (horizon_days >= 0),
    price_used            NUMERIC(12, 2) NOT NULL,
    discount_pct          NUMERIC(5, 2)  NOT NULL DEFAULT 0,
    stock_at_prediction   INTEGER        NOT NULL,
    predicted_daily_sales NUMERIC(12, 3) NOT NULL CHECK (predicted_daily_sales >= 0),
    predicted_total_sales NUMERIC(12, 3) NOT NULL CHECK (predicted_total_sales >= 0),
    predicted_unsold      NUMERIC(12, 3) NOT NULL CHECK (predicted_unsold >= 0),
    prob_unsold           NUMERIC(5, 4)  NOT NULL CHECK (prob_unsold BETWEEN 0 AND 1),
    method                VARCHAR(40)    NOT NULL,
    model_version         VARCHAR(60),
    explanation           TEXT,
    superseded            BOOLEAN        NOT NULL DEFAULT FALSE,
    actual_total_sales    NUMERIC(12, 3),
    evaluated_at          TIMESTAMPTZ,
    created_at            TIMESTAMPTZ    NOT NULL DEFAULT now()
);
CREATE INDEX idx_ml_pred_product ON ml_predictions (product_id, created_at DESC);

CREATE TABLE price_recommendations (
    id                       BIGSERIAL PRIMARY KEY,
    product_id               BIGINT         NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    prediction_id            BIGINT REFERENCES ml_predictions (id) ON DELETE SET NULL,
    original_price           NUMERIC(12, 2) NOT NULL,
    current_price            NUMERIC(12, 2) NOT NULL,
    recommended_price        NUMERIC(12, 2) NOT NULL CHECK (recommended_price > 0),
    recommended_discount_pct NUMERIC(5, 2)  NOT NULL CHECK (recommended_discount_pct BETWEEN 0 AND 100),
    stock_at_recommendation  INTEGER        NOT NULL,
    days_to_expiry           INTEGER        NOT NULL,
    expected_sales           NUMERIC(12, 3) NOT NULL,
    expected_remaining       NUMERIC(12, 3) NOT NULL,
    expected_revenue         NUMERIC(14, 2) NOT NULL,
    expected_profit          NUMERIC(14, 2) NOT NULL,
    baseline_revenue         NUMERIC(14, 2) NOT NULL,
    baseline_remaining       NUMERIC(12, 3) NOT NULL,
    competitor_unit_price    NUMERIC(12, 4),
    scenarios_json           TEXT           NOT NULL,
    explanation_en           TEXT           NOT NULL,
    explanation_az           TEXT           NOT NULL,
    method                   VARCHAR(40)    NOT NULL,
    status                   VARCHAR(20)    NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'MODIFIED', 'SUPERSEDED', 'CANCELLED')),
    final_discount_pct       NUMERIC(5, 2),
    final_price              NUMERIC(12, 2),
    decided_by               BIGINT REFERENCES users (id) ON DELETE SET NULL,
    decided_at               TIMESTAMPTZ,
    decision_note            VARCHAR(500),
    created_at               TIMESTAMPTZ    NOT NULL DEFAULT now()
);
CREATE INDEX idx_price_rec_status ON price_recommendations (status, created_at DESC);
CREATE UNIQUE INDEX uq_price_rec_pending ON price_recommendations (product_id) WHERE status = 'PENDING';

CREATE TABLE price_history (
    id                BIGSERIAL PRIMARY KEY,
    product_id        BIGINT         NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    old_price         NUMERIC(12, 2) NOT NULL,
    new_price         NUMERIC(12, 2) NOT NULL CHECK (new_price > 0),
    discount_pct      NUMERIC(5, 2)  NOT NULL DEFAULT 0,
    reason            VARCHAR(20)    NOT NULL CHECK (reason IN ('RECOMMENDATION', 'MANUAL', 'IMPORT', 'RESET', 'EXPIRED')),
    recommendation_id BIGINT REFERENCES price_recommendations (id) ON DELETE SET NULL,
    changed_by        BIGINT REFERENCES users (id) ON DELETE SET NULL,
    changed_at        TIMESTAMPTZ    NOT NULL DEFAULT now()
);
CREATE INDEX idx_price_history_product ON price_history (product_id, changed_at DESC);

-- ---------- Notifications & audit ----------
CREATE TABLE notifications (
    id          BIGSERIAL PRIMARY KEY,
    type        VARCHAR(30)  NOT NULL CHECK (type IN
        ('EXPIRING_SOON', 'CRITICAL_STOCK', 'EXPIRED', 'NEW_RECOMMENDATION', 'BOYCOTT_UPDATE',
         'BOYCOTT_REVIEW', 'IMPORT_ERROR', 'COMPETITOR_PRICE_CHANGE')),
    severity    VARCHAR(10)  NOT NULL CHECK (severity IN ('INFO', 'WARNING', 'CRITICAL')),
    target_role VARCHAR(20) CHECK (target_role IN ('ADMIN', 'MANAGER', 'STAFF')),
    user_id     BIGINT REFERENCES users (id) ON DELETE CASCADE,
    product_id  BIGINT REFERENCES products (id) ON DELETE CASCADE,
    title_en    VARCHAR(200) NOT NULL,
    title_az    VARCHAR(200) NOT NULL,
    message_en  VARCHAR(1000) NOT NULL,
    message_az  VARCHAR(1000) NOT NULL,
    dedupe_key  VARCHAR(200) UNIQUE,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_created ON notifications (created_at DESC);

CREATE TABLE notification_reads (
    notification_id BIGINT      NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
    user_id         BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    read_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (notification_id, user_id)
);

CREATE TABLE audit_logs (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT REFERENCES users (id) ON DELETE SET NULL,
    user_email  VARCHAR(255),
    action      VARCHAR(60)  NOT NULL,
    entity_type VARCHAR(60),
    entity_id   VARCHAR(60),
    details     TEXT,
    ip_address  VARCHAR(64),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_created ON audit_logs (created_at DESC);
CREATE INDEX idx_audit_entity ON audit_logs (entity_type, entity_id);

CREATE TABLE import_jobs (
    id            BIGSERIAL PRIMARY KEY,
    file_name     VARCHAR(255) NOT NULL,
    import_type   VARCHAR(30)  NOT NULL CHECK (import_type IN ('PRODUCTS', 'COMPETITOR_PRICES')),
    status        VARCHAR(20)  NOT NULL CHECK (status IN ('PREVIEW', 'COMPLETED', 'FAILED')),
    total_rows    INTEGER      NOT NULL DEFAULT 0,
    imported_rows INTEGER      NOT NULL DEFAULT 0,
    error_rows    INTEGER      NOT NULL DEFAULT 0,
    result_json   TEXT,
    user_id       BIGINT REFERENCES users (id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
