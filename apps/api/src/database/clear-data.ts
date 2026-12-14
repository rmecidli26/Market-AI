import type { PoolClient } from 'pg';

/**
 * Deletes a company's business data for good (shared by the console button and the `db:clear` command).
 *   scope 'sales': only the sales history;
 *   scope 'all':   catalog, stock and its movements, sales, prices, AI proposals, campaigns, transfers, approvals.
 * Users, branches, roles, settings and the audit log stay. The stock ledger is append-only except for this purge
 * (the same narrow exception as the expired-batch purge, migration 0020), so the caller must be inside one transaction.
 * Returns how many rows were deleted per table.
 */
export async function clearCompanyData(c: PoolClient, companyId: string, scope: 'sales' | 'all'): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const del = async (table: string, where = 'TRUE') => {
    const r = await c.query(`DELETE FROM ${table} WHERE company_id = $1 AND ${where}`, [companyId]);
    counts[table] = r.rowCount ?? 0;
  };
  await c.query(`SELECT set_config('app.purging_batches', 'on', true)`);
  if (scope === 'sales') {
    await del('sales_history');
    return counts;
  }
  // Children first. Alerts only point at approvals, so the link is cleared and the alerts stay.
  await c.query(`UPDATE security_alerts SET approval_id = NULL WHERE company_id = $1 AND approval_id IS NOT NULL`, [companyId]);
  await del('approval_requests');
  await del('campaign_items');
  await del('discount_campaigns');
  await del('discount_proposals');
  await del('stock_transfer_requests');
  await del('stock_movements');
  await del('sales_history');
  await del('branch_inventory');
  await del('product_batches');
  await del('price_history');
  await del('cost_history');
  await del('product_barcodes');
  await del('product_variants');
  await del('products');
  await del('product_groups');
  await del('ai_engine_configs', 'category_id IS NOT NULL');
  await del('categories');
  await del('brands');
  await del('suppliers');
  await del('import_jobs');
  return counts;
}
