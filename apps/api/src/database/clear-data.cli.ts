import { Pool } from 'pg';
import { AuditService } from '../audit/audit.service';
import { loadEnv } from '../config/env';
import { clearCompanyData } from './clear-data';
import { withTenant } from './tenant';

/**
 * Empties a company's business data from the command line (use it when the console button is not available).
 *   pnpm db:clear                      shows what WOULD be deleted for the DEMO company (nothing is changed)
 *   pnpm db:clear --yes                deletes everything: products, stock, sales, prices, AI proposals, …
 *   pnpm db:clear --yes --sales-only   deletes only the sales history
 *   pnpm db:clear --company=CODE       picks another company by its code
 * Users, branches, settings and the audit log stay. It cannot be undone.
 */
async function main(): Promise<void> {
  const env = loadEnv();
  const args = process.argv.slice(2);
  const yes = args.includes('--yes');
  const scope = args.includes('--sales-only') ? 'sales' : 'all';
  const code = args.find((a) => a.startsWith('--company='))?.slice('--company='.length);
  const pool = new Pool({ connectionString: env.DATABASE_URL });
  try {
    console.log(`Database: ${new URL(env.DATABASE_URL).host}`);
    // Step 1 (platform view): find the company and show what it holds.
    const info = await withTenant(pool, { platformAdmin: true }, async (c) => {
      const company = (
        await c.query(
          code
            ? `SELECT id, code, name, is_demo FROM companies WHERE code = $1 AND deleted_at IS NULL`
            : `SELECT id, code, name, is_demo FROM companies WHERE is_demo AND deleted_at IS NULL ORDER BY created_at LIMIT 1`,
          code ? [code] : [],
        )
      ).rows[0];
      if (!company) throw new Error(code ? `No company with code ${code}` : 'No DEMO company found (use --company=CODE)');
      return company as { id: string; code: string; name: string };
    });
    const tables = ['product_variants', 'product_batches', 'stock_movements', 'sales_history', 'discount_proposals', 'price_history'];
    const show = async (label: string) => {
      const n = await withTenant(pool, { companyId: info.id }, async (c) =>
        Promise.all(tables.map(async (t) => Number((await c.query(`SELECT count(*) FROM ${t} WHERE company_id = $1`, [info.id])).rows[0].count))),
      );
      console.log(`${label}: ${tables.map((x, i) => `${x}=${n[i]}`).join(', ')}`);
    };
    console.log(`Company: ${info.name} (${info.code})  scope: ${scope === 'all' ? 'everything' : 'sales only'}`);
    await show('Now');
    if (!yes) {
      console.log('Nothing deleted. Add --yes to delete.');
      return;
    }
    // Step 2: delete inside that company's own context (the stock ledger purge policy requires it).
    const counts = await withTenant(pool, { companyId: info.id }, async (c) => {
      const r = await clearCompanyData(c, info.id, scope);
      await new AuditService().record(c, { companyId: info.id, actorUserId: null, action: 'data.cleared', entityType: 'company', entityId: info.id, metadata: { scope, counts: r, via: 'cli' } });
      return r;
    });
    console.log('Deleted rows:', JSON.stringify(counts));
    await show('After');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
