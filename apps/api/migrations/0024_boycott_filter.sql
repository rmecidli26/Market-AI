-- 0024 Boycott filter. The company lists brands/words it wants to keep off its screens; when the filter is on, the
-- matching products disappear from every list, chart, figure and the journal, but nothing is deleted from the database.
--
-- How the hiding works: boycott_hidden_variants holds the matching products (only while the filter is on). A restrictive
-- row-level policy on every table that carries a product hides those rows in READ requests (the API sets
-- app.hide_boycott = 'on' for GET requests). Writes (imports, AI runs, stock receipts) see everything, so no data is lost
-- and turning the filter off brings everything back at once.
ALTER TABLE company_settings ADD COLUMN boycott_filter boolean NOT NULL DEFAULT false;

CREATE TABLE boycott_brands (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies (id),
  pattern    text NOT NULL CHECK (length(btrim(pattern)) BETWEEN 2 AND 60),
  label      text CHECK (label IS NULL OR length(label) <= 120),
  source     text CHECK (source IS NULL OR length(source) <= 200),
  active     boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX boycott_brands_pattern_idx ON boycott_brands (company_id, lower(btrim(pattern)));
SELECT app.enable_tenant_rls('boycott_brands');

CREATE TABLE boycott_hidden_variants (
  variant_id uuid PRIMARY KEY REFERENCES product_variants (id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES companies (id)
);
SELECT app.enable_tenant_rls('boycott_hidden_variants');

-- Recomputes which products match: for one company, or for one product when p_variant is given.
CREATE FUNCTION app.boycott_refresh(p_company uuid, p_variant uuid DEFAULT NULL) RETURNS void
  LANGUAGE sql AS
$$
  DELETE FROM boycott_hidden_variants WHERE company_id = p_company AND (p_variant IS NULL OR variant_id = p_variant);
  INSERT INTO boycott_hidden_variants (variant_id, company_id)
  SELECT v.id, v.company_id
    FROM product_variants v
    LEFT JOIN products p ON p.id = v.product_id
    LEFT JOIN brands br ON br.id = p.brand_id
   WHERE v.company_id = p_company AND (p_variant IS NULL OR v.id = p_variant) AND v.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM company_settings cs WHERE cs.company_id = v.company_id AND cs.boycott_filter)
     AND EXISTS (SELECT 1 FROM boycott_brands b
                  WHERE b.company_id = v.company_id AND b.active
                    AND (position(lower(btrim(b.pattern)) IN lower(v.full_name)) > 0
                         OR position(lower(btrim(b.pattern)) IN lower(coalesce(br.name, ''))) > 0))
  ON CONFLICT DO NOTHING;
$$;

-- A new or renamed product is checked at once.
CREATE FUNCTION app.boycott_variant_trg() RETURNS trigger
  LANGUAGE plpgsql AS
$$
BEGIN
  PERFORM app.boycott_refresh(NEW.company_id, NEW.id);
  RETURN NULL;
END
$$;
CREATE TRIGGER product_variants_boycott AFTER INSERT OR UPDATE OF full_name, product_id, deleted_at ON product_variants
  FOR EACH ROW EXECUTE FUNCTION app.boycott_variant_trg();

-- The hiding itself.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('product_variants', 'id'), ('product_batches', 'variant_id'), ('branch_inventory', 'variant_id'),
      ('sales_history', 'variant_id'), ('discount_proposals', 'variant_id'), ('stock_movements', 'variant_id'),
      ('price_history', 'variant_id'), ('cost_history', 'variant_id'), ('stock_transfer_requests', 'variant_id'),
      ('product_barcodes', 'variant_id')) AS t(tbl, col)
  LOOP
    EXECUTE format(
      'CREATE POLICY boycott_hide ON %I AS RESTRICTIVE FOR SELECT USING ('
      || 'current_setting(''app.hide_boycott'', true) IS DISTINCT FROM ''on'' '
      || 'OR NOT EXISTS (SELECT 1 FROM boycott_hidden_variants h WHERE h.variant_id = %I.%I))', r.tbl, r.tbl, r.col);
  END LOOP;
END
$$;
