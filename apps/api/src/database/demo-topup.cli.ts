import { Pool } from 'pg';
import { loadEnv } from '../config/env';
import { withTenant } from './tenant';

/**
 * Extends the demo sales history up to yesterday, so the charts do not end in a flat line after the demo
 * data was loaded a few days ago. Each branch/product continues at its own recent daily average (last 28
 * days of its data, with ±25% noise). Touches only the is_demo company and only adds rows (source 'demo').
 * Run it again any time: it only fills days that are missing.
 */
async function main(): Promise<void> {
  const env = loadEnv();
  if (env.NODE_ENV === 'production') throw new Error('Refusing to touch demo data in production');
  const pool = new Pool({ connectionString: env.DATABASE_URL });
  try {
    const added = await withTenant(pool, { platformAdmin: true }, async (c) => {
      const r = await c.query(
        `WITH last AS (
           SELECT sh.company_id, sh.branch_id, sh.variant_id, max(sh.sold_on) AS last_day
             FROM sales_history sh JOIN companies co ON co.id = sh.company_id
            WHERE co.is_demo AND sh.source = 'demo'
            GROUP BY 1, 2, 3
         ), prof AS (
           SELECT l.company_id, l.branch_id, l.variant_id, l.last_day,
                  coalesce(sum(sh.quantity) FILTER (WHERE sh.sold_on > l.last_day - 28), 0)::float / 28 AS per_day,
                  (array_agg(sh.unit_price ORDER BY sh.sold_on DESC))[1] AS price,
                  (array_agg(sh.unit_cost ORDER BY sh.sold_on DESC))[1] AS cost
             FROM last l JOIN sales_history sh ON sh.company_id = l.company_id AND sh.branch_id = l.branch_id AND sh.variant_id = l.variant_id AND sh.source = 'demo'
            GROUP BY 1, 2, 3, 4
         ), gen AS (
           SELECT p.*, (p.last_day + g) AS day, greatest(0, round(p.per_day * (0.75 + random() * 0.5)))::int AS q
             FROM prof p, LATERAL generate_series(1, (now() AT TIME ZONE 'Asia/Baku')::date - 1 - p.last_day) g
            WHERE p.last_day < (now() AT TIME ZONE 'Asia/Baku')::date - 1 AND p.price IS NOT NULL
         )
         INSERT INTO sales_history (company_id, branch_id, variant_id, sold_on, quantity, unit_price, revenue, discount, unit_cost, source)
         SELECT company_id, branch_id, variant_id, day, q, price, q * price, 0, cost, 'demo' FROM gen WHERE q > 0`,
      );
      return r.rowCount ?? 0;
    });
    console.log(added ? `Added ${added} demo sales rows up to yesterday.` : 'Nothing to add: demo sales already reach yesterday.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
