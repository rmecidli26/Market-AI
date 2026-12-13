-- The first sign-in into an empty database creates a company "Mənim marketim" with an empty branch.
-- If the demo market was loaded afterwards, those accounts see nothing. Where such a company has no
-- products, batches or sales at all, its accounts move to the market that holds the data and the empty
-- company is archived (soft-deleted; nothing is erased). Companies with any data are never touched.
SELECT set_config('app.platform_admin', 'on', true);

DO $$
DECLARE
  target uuid;
  e record;
BEGIN
  SELECT id INTO target FROM companies WHERE is_demo AND deleted_at IS NULL ORDER BY created_at LIMIT 1;
  IF target IS NULL THEN RETURN; END IF;
  FOR e IN
    SELECT c.id FROM companies c
     WHERE NOT c.is_demo AND c.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM products p WHERE p.company_id = c.id)
       AND NOT EXISTS (SELECT 1 FROM product_batches b WHERE b.company_id = c.id)
       AND NOT EXISTS (SELECT 1 FROM sales_history s WHERE s.company_id = c.id)
       -- only plain accounts: shared roles, no per-account permission overrides
       AND NOT EXISTS (SELECT 1 FROM users u JOIN roles r ON r.id = u.role_id WHERE u.company_id = c.id AND r.company_id IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM user_permissions up WHERE up.company_id = c.id)
  LOOP
   BEGIN
    UPDATE users u SET
      company_id = target,
      branch_id = CASE WHEN (SELECT scope FROM roles r WHERE r.id = u.role_id) = 'branch'
                       THEN (SELECT id FROM branches WHERE company_id = target AND deleted_at IS NULL ORDER BY code LIMIT 1)
                  END
     WHERE u.company_id = e.id AND u.deleted_at IS NULL;
    UPDATE user_sessions SET company_id = target WHERE company_id = e.id;
    UPDATE branches SET deleted_at = now() WHERE company_id = e.id AND deleted_at IS NULL;
    UPDATE companies SET deleted_at = now() WHERE id = e.id;
   EXCEPTION WHEN OTHERS THEN
    -- Not worth blocking the deploy: leave this company as it is.
    RAISE NOTICE 'company % not merged: %', e.id, SQLERRM;
   END;
  END LOOP;
END
$$;
