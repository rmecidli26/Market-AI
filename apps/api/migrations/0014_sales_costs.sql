-- 0014 Professional sales data: cost at the time of sale, cost history, idempotent daily sales imports.

-- The data fixes below run across all companies (row-level security would hide every row otherwise).
SELECT set_config('app.platform_admin', 'on', true);

-- 1. The cost price is stored on every sale, so profit stays correct when the cost changes later.
--    Old rows are filled with today's cost (the best value we have).
ALTER TABLE sales_history ADD COLUMN unit_cost bigint CHECK (unit_cost >= 0);
UPDATE sales_history sh SET unit_cost = v.cost_price FROM product_variants v WHERE v.id = sh.variant_id AND sh.unit_cost IS NULL;

-- 2. One row per branch, product, day and source (except POS, which may send many receipts a day).
--    Uploading the same day again replaces it instead of counting it twice.
DELETE FROM sales_history a USING sales_history b
 WHERE a.source <> 'pos' AND a.source = b.source AND a.branch_id = b.branch_id AND a.variant_id = b.variant_id
   AND a.sold_on = b.sold_on AND a.id < b.id;
CREATE UNIQUE INDEX sales_history_daily_uidx ON sales_history (branch_id, variant_id, sold_on, source) WHERE source <> 'pos';

-- 3. Cost history: every change of a product's cost price is kept (written by a trigger, so every
--    path that changes the cost — the app, imports, SQL — is covered).
CREATE TABLE cost_history (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id  uuid NOT NULL REFERENCES companies (id),
  variant_id  uuid NOT NULL REFERENCES product_variants (id),
  cost        bigint NOT NULL CHECK (cost >= 0),
  valid_from  timestamptz NOT NULL DEFAULT now(),
  valid_to    timestamptz
);
CREATE INDEX cost_history_variant_idx ON cost_history (variant_id, valid_from DESC);
SELECT app.enable_tenant_rls('cost_history');

CREATE FUNCTION app.track_cost() RETURNS trigger
  LANGUAGE plpgsql AS
$$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.cost_price IS DISTINCT FROM OLD.cost_price THEN
    UPDATE cost_history SET valid_to = now() WHERE variant_id = NEW.id AND valid_to IS NULL;
    INSERT INTO cost_history (company_id, variant_id, cost) VALUES (NEW.company_id, NEW.id, NEW.cost_price);
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER product_variants_cost_history AFTER INSERT OR UPDATE OF cost_price ON product_variants
  FOR EACH ROW EXECUTE FUNCTION app.track_cost();
INSERT INTO cost_history (company_id, variant_id, cost, valid_from)
SELECT company_id, id, cost_price, created_at FROM product_variants;

-- 4. A sale that arrives without a cost (CSV without unit_cost, POS) gets the product's cost of that moment.
CREATE FUNCTION app.fill_sale_cost() RETURNS trigger
  LANGUAGE plpgsql AS
$$
BEGIN
  IF NEW.unit_cost IS NULL THEN
    SELECT cost_price INTO NEW.unit_cost FROM product_variants WHERE id = NEW.variant_id;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER sales_history_fill_cost BEFORE INSERT ON sales_history
  FOR EACH ROW EXECUTE FUNCTION app.fill_sale_cost();

SELECT set_config('app.platform_admin', '', true);
