/** Permission catalogue. Must match apps/api/migrations/0005_reference_data.sql (tested). */
export const PERMISSIONS = [
  'company.manage',
  'branch.manage',
  'user.view',
  'user.manage',
  'role.manage',
  'catalog.view',
  'catalog.edit',
  'catalog.delete',
  'batch.view',
  'batch.edit',
  'inventory.view',
  'inventory.adjust',
  'inventory.write_off',
  'inventory.remove_request',
  'inventory.approve_removal',
  'discount.view',
  'discount.approve',
  'price.approve_below_cost',
  'campaign.view',
  'campaign.manage',
  'campaign.approve',
  'transfer.view',
  'transfer.request',
  'transfer.approve',
  'transfer.receive',
  'security.view',
  'audit.view',
  'report.view',
  'integration.manage',
  'notification.manage',
  'ai.configure',
  'journal.export',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const SYSTEM_ROLES = [
  'super_admin',
  'company_admin',
  'branch_manager',
  'branch_employee',
] as const;

export type SystemRole = (typeof SYSTEM_ROLES)[number];
