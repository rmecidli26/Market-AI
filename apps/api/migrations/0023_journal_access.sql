-- 0023 (1) Products that were removed from the catalog (soft delete) are no longer sellable stock, so they vanish from
--       the dashboard, expiry pages, AI and the journal at once.
--      (2) New permission journal.export: printing / downloading the journal. Company admins have it; others ask for it.
--      (3) access_requests: the inbox where a user asks for such a permission and an admin decides.
CREATE OR REPLACE VIEW sellable_batches WITH (security_invoker = true) AS
  SELECT pb.* FROM product_batches pb
   WHERE pb.expires_on > (now() AT TIME ZONE 'Asia/Baku')::date
     AND pb.status IN ('active', 'discounted')
     AND pb.quantity_on_hand > 0
     AND EXISTS (SELECT 1 FROM product_variants v WHERE v.id = pb.variant_id AND v.deleted_at IS NULL);

-- Offers for products that were removed from the catalog are closed once, here; the catalog service does the same
-- from now on whenever a product is removed.
SELECT set_config('app.platform_admin', 'on', true);
UPDATE discount_proposals dp SET status = 'expired', valid_to = now()
 WHERE dp.status IN ('proposed', 'approved')
   AND EXISTS (SELECT 1 FROM product_variants v WHERE v.id = dp.variant_id AND v.deleted_at IS NOT NULL);

INSERT INTO permissions (code, module, description) VALUES
  ('journal.export', 'pricing', 'Print and download the discount journal');
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
 WHERE r.code IN ('super_admin', 'company_admin') AND r.company_id IS NULL AND p.code = 'journal.export';
-- role_permissions is row-level secured: the grant above needs the platform context, so it is closed only here.
SELECT set_config('app.platform_admin', '', true);

CREATE TABLE access_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid NOT NULL REFERENCES companies (id),
  branch_id       uuid,
  user_id         uuid NOT NULL REFERENCES users (id),
  permission_code text NOT NULL CHECK (permission_code IN ('journal.export')),
  note            text CHECK (note IS NULL OR length(note) <= 500),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'revoked')),
  decided_by      uuid REFERENCES users (id),
  decided_at      timestamptz,
  decision_note   text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id, branch_id) REFERENCES branches (company_id, id)
);
CREATE INDEX access_requests_company_idx ON access_requests (company_id, status, created_at DESC);
SELECT app.enable_tenant_rls('access_requests');
