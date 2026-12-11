-- 0010 Sales and price history, AI engine configuration, forecasts, discount proposals.
CREATE TABLE sales_history (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id  uuid NOT NULL REFERENCES companies (id),
  branch_id   uuid NOT NULL,
  variant_id  uuid NOT NULL REFERENCES product_variants (id),
  batch_id    uuid REFERENCES product_batches (id),
  sold_on     date NOT NULL,
  quantity    integer NOT NULL CHECK (quantity >= 0),
  unit_price  bigint NOT NULL CHECK (unit_price >= 0),
  revenue     bigint NOT NULL CHECK (revenue >= 0),
  discount    bigint NOT NULL DEFAULT 0 CHECK (discount >= 0),
  source      text NOT NULL DEFAULT 'import' CHECK (source IN ('pos', 'import', 'demo')),
  FOREIGN KEY (company_id, branch_id) REFERENCES branches (company_id, id)
);
CREATE INDEX sales_history_lookup_idx ON sales_history (branch_id, variant_id, sold_on);
CREATE INDEX sales_history_company_day_idx ON sales_history (company_id, sold_on);

CREATE TABLE price_history (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id  uuid NOT NULL REFERENCES companies (id),
  branch_id   uuid,
  variant_id  uuid NOT NULL REFERENCES product_variants (id),
  price       bigint NOT NULL CHECK (price >= 0),
  valid_from  timestamptz NOT NULL DEFAULT now(),
  valid_to    timestamptz,
  source      text NOT NULL CHECK (source IN ('catalog', 'campaign', 'manual', 'import', 'demo')),
  campaign_id uuid,
  changed_by  uuid REFERENCES users (id)
);
CREATE INDEX price_history_variant_idx ON price_history (variant_id, valid_from DESC);

-- Versioned fuzzy rule sets and membership breakpoints per company (category overrides allowed).
CREATE TABLE ai_engine_configs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies (id),
  category_id uuid REFERENCES categories (id),
  version     integer NOT NULL,
  config      jsonb NOT NULL,
  is_active   boolean NOT NULL DEFAULT true,
  created_by  uuid REFERENCES users (id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (company_id, category_id, version)
);

CREATE TABLE discount_proposals (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id         uuid NOT NULL REFERENCES companies (id),
  branch_id          uuid NOT NULL,
  batch_id           uuid NOT NULL REFERENCES product_batches (id),
  variant_id         uuid NOT NULL REFERENCES product_variants (id),
  campaign_id        uuid,
  current_price      bigint NOT NULL,
  proposed_price     bigint NOT NULL CHECK (proposed_price >= 0),
  discount_pct       numeric(5,2) NOT NULL CHECK (discount_pct BETWEEN 0 AND 90),
  intensity          numeric(5,4) NOT NULL,
  confidence         text NOT NULL CHECK (confidence IN ('high', 'medium', 'low')),
  below_cost         boolean NOT NULL DEFAULT false,
  expected_units     numeric(12,2) NOT NULL,
  expected_unsold    numeric(12,2) NOT NULL,
  expected_revenue   bigint NOT NULL,
  expected_profit    bigint NOT NULL,
  baseline_profit    bigint NOT NULL,
  expected_waste     bigint NOT NULL,
  explanation        jsonb NOT NULL,
  engine_version     text NOT NULL,
  status             text NOT NULL DEFAULT 'proposed'
                       CHECK (status IN ('proposed', 'approved', 'rejected', 'superseded', 'expired')),
  decided_by         uuid REFERENCES users (id),
  decided_at         timestamptz,
  decision_note      text,
  valid_from         timestamptz,
  valid_to           timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, branch_id) REFERENCES branches (company_id, id)
);
CREATE INDEX discount_proposals_status_idx ON discount_proposals (company_id, status, created_at DESC);
CREATE INDEX discount_proposals_batch_idx ON discount_proposals (batch_id);

SELECT app.enable_tenant_rls('sales_history');
SELECT app.enable_tenant_rls('price_history');
SELECT app.enable_tenant_rls('ai_engine_configs');
SELECT app.enable_tenant_rls('discount_proposals');
