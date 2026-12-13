/**
 * Sets up one clear transfer situation in the DEMO company so the AI's transfer suggestion can be tested:
 *
 *   - one branch (the "sender") gets a big batch of a product that expires in 10 days and sells slowly there;
 *   - another branch (the "receiver") sells the same product quickly and has almost no stock left.
 *
 * Run it after `pnpm db:seed:demo`, then press "AI analizini işə sal": the proposal for the sender's batch
 * should say "Transfer option: <receiver> could sell about N units".
 *
 *   pnpm db:scenario:transfer                 picks a suitable product automatically
 *   pnpm db:scenario:transfer --sku=SKU-CODE  uses this product
 *
 * Only touches the company flagged is_demo. Stock changes go through the stock ledger (receipt / adjustment
 * movements labelled "DEMO transfer scenario"), so nothing is edited silently.
 */
import { Pool } from 'pg';
import { loadEnv } from '../config/env';
import { withTenant } from './tenant';

const NOTE = 'DEMO transfer scenario';
const DAYS_LEFT = 10;

async function main(): Promise<void> {
  const env = loadEnv();
  if (env.NODE_ENV === 'production') throw new Error('Refusing to change data when NODE_ENV=production');
  const sku = process.argv.find((a) => a.startsWith('--sku='))?.slice(6) || null;
  const pool = new Pool({ connectionString: env.DATABASE_URL });
  try {
    await withTenant(pool, { platformAdmin: true }, async (c) => {
      const company = (await c.query(`SELECT id, name FROM companies WHERE is_demo AND deleted_at IS NULL ORDER BY created_at LIMIT 1`)).rows[0];
      if (!company) throw new Error('No DEMO company found. Run `pnpm db:seed:demo` first.');
      const companyId: string = company.id;
      const actor = (
        await c.query(
          `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE u.company_id = $1 AND r.code = 'company_admin' AND u.deleted_at IS NULL ORDER BY u.created_at LIMIT 1`,
          [companyId],
        )
      ).rows[0]?.id ?? null;

      // A product that one branch sells much faster than another, with a cost high enough that a transfer pays.
      const pick = (
        await c.query(
          `WITH s AS (
             SELECT variant_id, branch_id, sum(quantity)::float / 28 AS pd
               FROM sales_history WHERE company_id = $1 AND sold_on >= (now() AT TIME ZONE 'Asia/Baku')::date - 28
              GROUP BY 1, 2),
           r AS (SELECT variant_id, max(pd) AS hi, min(pd) AS lo, count(*) AS n FROM s GROUP BY 1)
           SELECT v.id, v.sku, v.full_name, v.cost_price, r.hi, r.lo
             FROM r JOIN product_variants v ON v.id = r.variant_id
            WHERE v.company_id = $1 AND r.n >= 3 AND r.hi >= 5 AND r.lo >= 0.3
              AND COALESCE(NULLIF(v.cost_price, 0), v.purchase_price) >= 100
              AND ($2::text IS NULL OR v.sku = $2)
            ORDER BY (r.hi / r.lo) DESC, r.hi DESC LIMIT 1`,
          [companyId, sku],
        )
      ).rows[0];
      if (!pick) throw new Error(sku ? `Product ${sku} has no usable sales history in several branches.` : 'No suitable product found (need sales history in the demo data).');

      const perBranch = (
        await c.query(
          `SELECT br.id, br.name, br.code, COALESCE(sum(sh.quantity), 0)::float / 28 AS pd
             FROM branches br
             LEFT JOIN sales_history sh ON sh.branch_id = br.id AND sh.variant_id = $2 AND sh.sold_on >= (now() AT TIME ZONE 'Asia/Baku')::date - 28
            WHERE br.company_id = $1 AND br.status = 'active' AND br.deleted_at IS NULL
            GROUP BY br.id ORDER BY pd DESC`,
          [companyId, pick.id],
        )
      ).rows;
      const receiver = perBranch[0];
      const sender = perBranch[perBranch.length - 1];
      if (!receiver || !sender || receiver.id === sender.id) throw new Error('Need at least two branches with sales.');

      // Receiver: leave about one day of sales in stock, through adjustment movements.
      let keep = Math.max(2, Math.round(receiver.pd));
      const recvBatches = (
        await c.query(
          `SELECT id, quantity_on_hand, status FROM product_batches
            WHERE company_id = $1 AND branch_id = $2 AND variant_id = $3 AND quantity_on_hand > 0 AND status IN ('active', 'discounted')
            ORDER BY expires_on FOR UPDATE`,
          [companyId, receiver.id, pick.id],
        )
      ).rows;
      for (const b of recvBatches) {
        const next = Math.min(b.quantity_on_hand, keep);
        keep -= next;
        if (next === b.quantity_on_hand) continue;
        await c.query(
          `INSERT INTO stock_movements (company_id, branch_id, batch_id, variant_id, movement_type, quantity, quantity_before, quantity_after, reason_code, note, actor_user_id)
           VALUES ($1, $2, $3, $4, 'adjustment', $5, $6, $7, 'adjustment', $8, $9)`,
          [companyId, receiver.id, b.id, pick.id, next - b.quantity_on_hand, b.quantity_on_hand, next, NOTE, actor],
        );
        await c.query(`UPDATE product_batches SET quantity_on_hand = $2, status = CASE WHEN $2 = 0 THEN 'depleted' ELSE status END WHERE id = $1`, [b.id, next]);
      }

      // Sender: a big batch that will not sell before it expires.
      const qty = Math.ceil(sender.pd * DAYS_LEFT * 6) + 80;
      const lot = 'TRF-DEMO';
      const existing = (
        await c.query(
          `SELECT id FROM product_batches WHERE branch_id = $1 AND variant_id = $2 AND lot_number = $3 AND expires_on = (now() AT TIME ZONE 'Asia/Baku')::date + $4::int`,
          [sender.id, pick.id, lot, DAYS_LEFT],
        )
      ).rows[0];
      if (!existing) {
        const batch = (
          await c.query(
            `INSERT INTO product_batches (company_id, branch_id, variant_id, lot_number, manufactured_on, expires_on, purchase_price, quantity_received, quantity_on_hand)
             VALUES ($1, $2, $3, $4, (now() AT TIME ZONE 'Asia/Baku')::date - 5, (now() AT TIME ZONE 'Asia/Baku')::date + $5::int, $6, $7, $7) RETURNING id`,
            [companyId, sender.id, pick.id, lot, DAYS_LEFT, pick.cost_price || 0, qty],
          )
        ).rows[0];
        await c.query(
          `INSERT INTO stock_movements (company_id, branch_id, batch_id, variant_id, movement_type, quantity, quantity_before, quantity_after, reason_code, note, actor_user_id)
           VALUES ($1, $2, $3, $4, 'receipt', $5, 0, $5, 'receipt', $6, $7)`,
          [companyId, sender.id, batch.id, pick.id, qty, NOTE, actor],
        );
      }

      const f = (n: number) => n.toFixed(1);
      console.log(`
Transfer scenario is ready (company: ${company.name}).

  Product:   ${pick.full_name}  (${pick.sku})
  Sender:    ${sender.name}: sells about ${f(sender.pd)} per day, now holds a batch of ${existing ? 'the earlier scenario batch' : qty + ' units'} expiring in ${DAYS_LEFT} days
  Receiver:  ${receiver.name}: sells about ${f(receiver.pd)} per day, stock cut to about ${Math.max(2, Math.round(receiver.pd))} units

Next:
  1. Sign in as a company admin and open  Endirimlər → AI endirimlər → AI analizini işə sal.
  2. Find the proposal for "${pick.full_name}" in ${sender.name}. Its explanation should list
     "Transfer option: ${receiver.name} could sell about N units".
  3. Create the transfer from there (or on the Transfers page), approve it, dispatch it, then receive it in ${receiver.name}.
`);
    });
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
