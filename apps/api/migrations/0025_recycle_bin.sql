-- 0025 Recycle bin. A removed product (product_variants.deleted_at) now disappears from EVERY read of the system at once:
-- lists, stock, expiry, AI, journal, dashboard, analytics, transfers, campaigns. Nothing is deleted from the database, the
-- "Deleted items" page shows what was removed (who, when) and restores it.
--
-- The hiding reuses the read-only mechanism of the boycott filter (0024): boycott_hidden_variants lists the products hidden
-- from GET requests, and the restrictive policies on the 10 product tables already honour it. A row now has a reason,
-- 'boycott' (filled by app.boycott_refresh) or 'deleted' (kept in step by the trigger below). Write requests still see
-- everything, so imports and restores keep working.

ALTER TABLE product_variants ADD COLUMN deleted_by uuid REFERENCES users (id);
CREATE INDEX product_variants_deleted_idx ON product_variants (company_id, deleted_at DESC) WHERE deleted_at IS NOT NULL;

ALTER TABLE boycott_hidden_variants
  ADD COLUMN reason text NOT NULL DEFAULT 'boycott' CHECK (reason IN ('boycott', 'deleted'));
ALTER TABLE boycott_hidden_variants DROP CONSTRAINT boycott_hidden_variants_pkey;
ALTER TABLE boycott_hidden_variants ADD PRIMARY KEY (variant_id, reason);
CREATE INDEX boycott_hidden_company_idx ON boycott_hidden_variants (company_id, reason);
COMMENT ON TABLE boycott_hidden_variants IS
  'Products hidden from read requests: reason boycott (company filter) or deleted (recycle bin). Never deleted from product_variants.';

-- The boycott refresh only owns the rows with reason = 'boycott'.
CREATE OR REPLACE FUNCTION app.boycott_refresh(p_company uuid, p_variant uuid DEFAULT NULL) RETURNS void
  LANGUAGE sql AS
$$
  DELETE FROM boycott_hidden_variants
   WHERE company_id = p_company AND reason = 'boycott' AND (p_variant IS NULL OR variant_id = p_variant);
  INSERT INTO boycott_hidden_variants (variant_id, company_id, reason)
  SELECT v.id, v.company_id, 'boycott'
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

-- A product that is removed is hidden at once; a product that is restored (or re-added by SKU) is shown again.
CREATE OR REPLACE FUNCTION app.boycott_variant_trg() RETURNS trigger
  LANGUAGE plpgsql AS
$$
BEGIN
  PERFORM app.boycott_refresh(NEW.company_id, NEW.id);
  IF NEW.deleted_at IS NOT NULL THEN
    INSERT INTO boycott_hidden_variants (variant_id, company_id, reason)
    VALUES (NEW.id, NEW.company_id, 'deleted') ON CONFLICT DO NOTHING;
  ELSIF TG_OP = 'UPDATE' THEN
    DELETE FROM boycott_hidden_variants WHERE variant_id = NEW.id AND reason = 'deleted';
  END IF;
  RETURN NULL;
END
$$;

-- Products removed before this migration: hide them and recover who removed them from the audit log.
SELECT set_config('app.platform_admin', 'on', true);
INSERT INTO boycott_hidden_variants (variant_id, company_id, reason)
SELECT id, company_id, 'deleted' FROM product_variants WHERE deleted_at IS NOT NULL
ON CONFLICT DO NOTHING;
UPDATE product_variants v SET deleted_by = a.actor_user_id
  FROM (SELECT DISTINCT ON (entity_id) entity_id, actor_user_id
          FROM audit_logs WHERE action = 'catalog.variant_deleted' AND actor_user_id IS NOT NULL
         ORDER BY entity_id, created_at DESC) a
 WHERE a.entity_id = v.id::text AND v.deleted_at IS NOT NULL AND v.deleted_by IS NULL;
SELECT set_config('app.platform_admin', '', true);
