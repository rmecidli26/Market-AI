import type { Pool, PoolClient } from 'pg';

export interface TenantContext {
  /** Company the request acts for; undefined only for platform (Super Admin) work. */
  companyId?: string;
  userId?: string;
  platformAdmin?: boolean;
  /** Read requests hide the products on the company's boycott list (see migration 0024). */
  hideBoycott?: boolean;
}

/**
 * Runs fn in one transaction with the tenant context set for row-level security.
 * set_config(..., true) scopes the values to this transaction, so pooled connections
 * never leak one tenant's context into the next request.
 */
export async function withTenant<T>(
  pool: Pool,
  ctx: TenantContext,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (!ctx.platformAdmin && !ctx.companyId) {
    throw new Error('Tenant context requires a companyId unless platformAdmin is set');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('app.company_id', $1, true),
              set_config('app.user_id', $2, true),
              set_config('app.platform_admin', $3, true),
              set_config('app.hide_boycott', $4, true)`,
      [ctx.companyId ?? '', ctx.userId ?? '', ctx.platformAdmin ? 'on' : 'off', ctx.hideBoycott ? 'on' : 'off'],
    );
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
