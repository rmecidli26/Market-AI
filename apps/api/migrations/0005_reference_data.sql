-- 0005 Reference data: permission catalogue and the four system roles.
-- Keep in sync with packages/schemas/src/permissions.ts (a test checks this).
INSERT INTO permissions (code, module, description) VALUES
  ('company.manage',            'tenancy',     'Create and edit companies'),
  ('branch.manage',             'tenancy',     'Create and edit branches'),
  ('user.view',                 'access',      'View user accounts'),
  ('user.manage',               'access',      'Create, edit and disable user accounts'),
  ('role.manage',               'access',      'Create and edit roles and grants'),
  ('catalog.view',              'catalog',     'View product groups, products and variants'),
  ('catalog.edit',              'catalog',     'Add and edit catalog products'),
  ('catalog.delete',            'catalog',     'Remove products from the catalog (soft delete)'),
  ('batch.view',                'batches',     'View product batches and expiry'),
  ('batch.edit',                'batches',     'Register and edit batches'),
  ('inventory.view',            'inventory',   'View branch stock and movements'),
  ('inventory.adjust',          'inventory',   'Adjust stock quantities'),
  ('inventory.write_off',       'inventory',   'Write off damaged or expired stock'),
  ('inventory.remove_request',  'inventory',   'Request removal of branch inventory'),
  ('inventory.approve_removal', 'inventory',   'Approve or reject held stock removals'),
  ('discount.view',             'pricing',     'View AI discount proposals'),
  ('discount.approve',          'pricing',     'Approve discount proposals'),
  ('price.approve_below_cost',  'pricing',     'Approve prices below cost'),
  ('campaign.view',             'campaigns',   'View campaigns'),
  ('campaign.manage',           'campaigns',   'Create and edit campaigns'),
  ('campaign.approve',          'campaigns',   'Approve campaigns'),
  ('transfer.view',             'transfers',   'View stock transfers'),
  ('transfer.request',          'transfers',   'Request stock transfers'),
  ('transfer.approve',          'transfers',   'Approve stock transfers'),
  ('transfer.receive',          'transfers',   'Pick and receive transferred stock'),
  ('security.view',             'security',    'View the Security Center'),
  ('audit.view',                'security',    'View audit logs'),
  ('report.view',               'reports',     'View reports and analytics'),
  ('integration.manage',        'integrations','Configure ERP, POS and import integrations'),
  ('notification.manage',       'notifications','Configure notification recipients'),
  ('ai.configure',              'ai',          'Edit AI engine rules and thresholds');

INSERT INTO roles (code, name, scope, is_system) VALUES
  ('super_admin',     'Super Admin',     'platform', true),
  ('company_admin',   'Company Admin',   'company',  true),
  ('branch_manager',  'Branch Manager',  'branch',   true),
  ('branch_employee', 'Branch Employee', 'branch',   true);

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
 WHERE r.code IN ('super_admin', 'company_admin') AND r.company_id IS NULL;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
  'user.view', 'catalog.view', 'batch.view', 'batch.edit', 'inventory.view', 'inventory.adjust',
  'inventory.write_off', 'inventory.remove_request', 'discount.view', 'discount.approve',
  'campaign.view', 'transfer.view', 'transfer.request', 'transfer.receive', 'security.view',
  'report.view'])
 WHERE r.code = 'branch_manager' AND r.company_id IS NULL;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
  'catalog.view', 'batch.view', 'batch.edit', 'inventory.view', 'inventory.adjust',
  'inventory.remove_request', 'transfer.receive'])
 WHERE r.code = 'branch_employee' AND r.company_id IS NULL;
