-- 0006 Row-level security: tenant isolation as a second wall behind the API's checks.
-- FORCE makes the policies apply to the table owner too. Superusers still bypass RLS,
-- so the application must connect as a non-superuser role.
-- Branch-level scoping (a manager sees only their branch) is enforced in the API layer.

ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE companies FORCE ROW LEVEL SECURITY;
CREATE POLICY companies_tenant ON companies
  USING (app.is_platform_admin() OR id = app.current_company_id())
  WITH CHECK (app.is_platform_admin());

ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE branches FORCE ROW LEVEL SECURITY;
CREATE POLICY branches_tenant ON branches
  USING (app.is_platform_admin() OR company_id = app.current_company_id())
  WITH CHECK (app.is_platform_admin() OR company_id = app.current_company_id());

ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
CREATE POLICY roles_tenant ON roles
  USING (company_id IS NULL OR app.is_platform_admin() OR company_id = app.current_company_id())
  WITH CHECK (app.is_platform_admin() OR company_id = app.current_company_id());

ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
CREATE POLICY role_permissions_tenant ON role_permissions
  USING (EXISTS (SELECT 1 FROM roles r WHERE r.id = role_id))
  WITH CHECK (app.is_platform_admin() OR EXISTS (
    SELECT 1 FROM roles r WHERE r.id = role_id AND r.company_id = app.current_company_id()));

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY users_tenant ON users
  USING (app.is_platform_admin() OR company_id = app.current_company_id())
  WITH CHECK (app.is_platform_admin() OR company_id = app.current_company_id());

ALTER TABLE user_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_permissions FORCE ROW LEVEL SECURITY;
CREATE POLICY user_permissions_tenant ON user_permissions
  USING (app.is_platform_admin() OR company_id = app.current_company_id())
  WITH CHECK (app.is_platform_admin() OR company_id = app.current_company_id());

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_logs_read ON audit_logs FOR SELECT
  USING (app.is_platform_admin() OR company_id = app.current_company_id());
CREATE POLICY audit_logs_insert ON audit_logs FOR INSERT
  WITH CHECK (app.is_platform_admin() OR company_id = app.current_company_id());
