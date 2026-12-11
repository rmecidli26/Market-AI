import { BadRequestException, Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/auth-user';
import { Db, one, rows, scopedBranch } from '../common/db.service';
import { imageExpr } from '../catalog/catalog.service';

const TODAY = `(now() AT TIME ZONE 'Asia/Baku')::date`;
/** Products matching the search: name, SKU, barcode, group, brand or category ("cola" = every Coca-Cola variant). */
const MATCH = `($1::text IS NULL OR v.full_name ILIKE '%' || $1 || '%' OR v.sku ILIKE $1 || '%' OR g.name ILIKE '%' || $1 || '%' OR g.code ILIKE '%' || $1 || '%'
               OR b.name ILIKE '%' || $1 || '%' OR cat.name ILIKE '%' || $1 || '%' OR EXISTS (SELECT 1 FROM product_barcodes pb WHERE pb.variant_id = v.id AND pb.barcode = $1))
              AND ($2::uuid IS NULL OR g.id = $2)`;
const VARIANTS = `SELECT v.id FROM product_variants v JOIN products p ON p.id = v.product_id JOIN product_groups g ON g.id = p.group_id
                   LEFT JOIN brands b ON b.id = p.brand_id LEFT JOIN categories cat ON cat.id = p.category_id
                  WHERE v.deleted_at IS NULL AND ${MATCH}`;

@Injectable()
export class AnalyticsService {
  constructor(private readonly db: Db) {}

  /**
   * Detailed sales analysis for one product, a group of products (search) or everything.
   * Profit = revenue − units × the cost price stored on each sale (today's cost for rows without one).
   */
  products(u: AuthUser, q: { q?: string; groupId?: string; branchId?: string; days?: string }) {
    const branch = scopedBranch(u, q.branchId);
    const days = Math.min(365, Math.max(7, Number(q.days) || 90));
    const term = q.q?.trim() || null;
    const group = q.groupId || null;
    return this.db.tx(u, async (c) => {
      const p = [term, group, branch, days];
      const variants = await rows(
        c,
        `SELECT v.id, v.full_name, v.sku, ${imageExpr('v')} AS image_url, g.name AS group_name, v.selling_price, v.cost_price,
                COALESCE(s.units, 0)::int AS units, COALESCE(s.revenue, 0)::bigint AS revenue, COALESCE(s.discount, 0)::bigint AS discount,
                (COALESCE(s.revenue, 0) - COALESCE(s.cost, 0))::bigint AS profit,
                COALESCE(st.qty, 0)::int AS stock, st.nearest_expiry,
                COALESCE(ph.then_price, v.selling_price) AS price_then, ph.min_price, ph.max_price, COALESCE(ph.changes, 0)::int AS price_changes
           FROM product_variants v JOIN products p ON p.id = v.product_id JOIN product_groups g ON g.id = p.group_id
           LEFT JOIN brands b ON b.id = p.brand_id LEFT JOIN categories cat ON cat.id = p.category_id
           LEFT JOIN LATERAL (SELECT sum(quantity) AS units, sum(revenue) AS revenue, sum(discount) AS discount, sum(quantity * COALESCE(sh.unit_cost, v.cost_price)) AS cost FROM sales_history sh
                               WHERE sh.variant_id = v.id AND ($3::uuid IS NULL OR sh.branch_id = $3) AND sh.sold_on >= ${TODAY} - $4::int) s ON true
           LEFT JOIN LATERAL (SELECT sum(quantity_on_hand) AS qty, min(expires_on) AS nearest_expiry FROM sellable_batches sb
                               WHERE sb.variant_id = v.id AND ($3::uuid IS NULL OR sb.branch_id = $3)) st ON true
           -- Company-wide shelf price over the period: price at the start, lowest, highest, number of changes.
           LEFT JOIN LATERAL (
             SELECT (SELECT price FROM price_history h0 WHERE h0.variant_id = v.id AND h0.branch_id IS NULL AND h0.source <> 'campaign'
                        AND h0.valid_from <= (${TODAY} - $4::int)::timestamp AT TIME ZONE 'Asia/Baku' ORDER BY h0.valid_from DESC LIMIT 1) AS then_price,
                    min(h.price) AS min_price, max(h.price) AS max_price, count(*) - 1 AS changes
               FROM price_history h
              WHERE h.variant_id = v.id AND h.branch_id IS NULL AND h.source <> 'campaign'
                AND (h.valid_to IS NULL OR h.valid_to > (${TODAY} - $4::int)::timestamp AT TIME ZONE 'Asia/Baku')) ph ON true
          WHERE v.deleted_at IS NULL AND ${MATCH}
          ORDER BY revenue DESC, v.full_name LIMIT 200`,
        p,
      );
      const daily = await rows(
        c,
        `SELECT d::date::text AS day, EXTRACT(ISODOW FROM d)::int AS dow,
                COALESCE(sum(sh.quantity), 0)::int AS units, COALESCE(sum(sh.revenue), 0)::bigint AS revenue,
                COALESCE(sum(sh.discount), 0)::bigint AS discount, COALESCE(sum(sh.revenue - sh.quantity * COALESCE(sh.unit_cost, v.cost_price)), 0)::bigint AS profit
           FROM generate_series((${TODAY} - $4::int)::timestamp, (${TODAY} - 1)::timestamp, interval '1 day') d
           LEFT JOIN sales_history sh ON sh.sold_on = d::date AND ($3::uuid IS NULL OR sh.branch_id = $3) AND sh.variant_id IN (${VARIANTS})
           LEFT JOIN product_variants v ON v.id = sh.variant_id
          GROUP BY d ORDER BY d`,
        p,
      );
      const prev = await one(
        c,
        `SELECT COALESCE(sum(sh.quantity), 0)::int AS units, COALESCE(sum(sh.revenue), 0)::bigint AS revenue,
                COALESCE(sum(sh.revenue - sh.quantity * COALESCE(sh.unit_cost, v.cost_price)), 0)::bigint AS profit
           FROM sales_history sh JOIN product_variants v ON v.id = sh.variant_id
          WHERE sh.variant_id IN (${VARIANTS}) AND ($3::uuid IS NULL OR sh.branch_id = $3)
            AND sh.sold_on >= ${TODAY} - $4::int * 2 AND sh.sold_on < ${TODAY} - $4::int`,
        p,
      );
      const byBranch = await rows(
        c,
        `SELECT br.id, br.name, COALESCE(sum(sh.quantity), 0)::int AS units, COALESCE(sum(sh.revenue), 0)::bigint AS revenue,
                COALESCE(sum(sh.revenue - sh.quantity * COALESCE(sh.unit_cost, v.cost_price)), 0)::bigint AS profit
           FROM branches br LEFT JOIN sales_history sh ON sh.branch_id = br.id AND sh.sold_on >= ${TODAY} - $4::int AND sh.variant_id IN (${VARIANTS})
           LEFT JOIN product_variants v ON v.id = sh.variant_id
          WHERE br.deleted_at IS NULL AND ($3::uuid IS NULL OR br.id = $3) GROUP BY br.id ORDER BY revenue DESC`,
        p,
      );
      // Open AI discount proposals for these products: what selling the stock at the proposed price would bring.
      const offers = await one(
        c,
        `SELECT count(*)::int AS count, COALESCE(sum(pb.quantity_on_hand), 0)::int AS units,
                COALESCE(sum(pb.quantity_on_hand * dp.proposed_price), 0)::bigint AS revenue,
                COALESCE(sum(pb.quantity_on_hand * (dp.proposed_price - COALESCE(NULLIF(v.cost_price, 0), pb.purchase_price, 0))), 0)::bigint AS profit
           FROM discount_proposals dp JOIN product_batches pb ON pb.id = dp.batch_id JOIN product_variants v ON v.id = dp.variant_id
          WHERE dp.status IN ('proposed', 'approved') AND pb.status IN ('active', 'discounted') AND pb.quantity_on_hand > 0
            AND dp.variant_id IN (${VARIANTS}) AND ($3::uuid IS NULL OR dp.branch_id = $3) AND $4::int > 0`,
        p,
      );
      const offerItems = await rows(
        c,
        `SELECT dp.id, v.full_name, br.name AS branch_name, dp.status, pb.quantity_on_hand AS qty,
                (pb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date) AS days_left,
                COALESCE(NULLIF(v.cost_price, 0), pb.purchase_price, 0) AS cost_price, dp.current_price, dp.discount_pct::float, dp.proposed_price
           FROM discount_proposals dp JOIN product_batches pb ON pb.id = dp.batch_id JOIN product_variants v ON v.id = dp.variant_id
           JOIN branches br ON br.id = dp.branch_id
          WHERE dp.status IN ('proposed', 'approved') AND pb.status IN ('active', 'discounted') AND pb.quantity_on_hand > 0
            AND dp.variant_id IN (${VARIANTS}) AND ($3::uuid IS NULL OR dp.branch_id = $3) AND $4::int > 0
          ORDER BY pb.expires_on, v.full_name LIMIT 50`,
        p,
      );
      offers.items = offerItems;
      // Price history of the matched products (company-wide), for the price chart of a single product.
      const prices = variants.length <= 12
        ? await rows(
            c,
            `SELECT variant_id, price, valid_from, valid_to FROM price_history
              WHERE variant_id = ANY($1::uuid[]) AND branch_id IS NULL AND source <> 'campaign'
                AND (valid_to IS NULL OR valid_to > (${TODAY} - $2::int)::timestamp AT TIME ZONE 'Asia/Baku')
              ORDER BY variant_id, valid_from`,
            [variants.map((v: any) => v.id), days],
          )
        : [];
      const sum = (k: string) => daily.reduce((a: number, d: any) => a + Number(d[k]), 0);
      const totals = {
        units: sum('units'),
        revenue: sum('revenue'),
        discount: sum('discount'),
        profit: sum('profit'),
        activeDays: daily.filter((d: any) => d.units > 0).length,
        stock: variants.reduce((a: number, v: any) => a + v.stock, 0),
      };
      const byWeekday = [1, 2, 3, 4, 5, 6, 7].map((dow) => {
        const ds = daily.filter((d: any) => d.dow === dow);
        return { dow, avgUnits: ds.length ? ds.reduce((a: number, d: any) => a + d.units, 0) / ds.length : 0 };
      });
      return { term, days, variants, daily, totals, prev, byBranch, byWeekday, offers, prices };
    });
  }

  /**
   * Sales totals for a date range: used by the "Satış yüklə" page to show what an upload changed
   * (called once before and once after the upload, for the uploaded period).
   */
  period(u: AuthUser, q: { from?: string; to?: string; branchId?: string }) {
    const iso = /^\d{4}-\d{2}-\d{2}$/;
    if (!q.from || !q.to || !iso.test(q.from) || !iso.test(q.to)) throw new BadRequestException('from and to must be YYYY-MM-DD');
    const branch = scopedBranch(u, q.branchId);
    return this.db.tx(u, async (c) => {
      const p = [q.from, q.to, branch];
      const t = await one(
        c,
        `SELECT COALESCE(sum(sh.quantity), 0)::bigint AS units, COALESCE(sum(sh.revenue), 0)::bigint AS revenue,
                COALESCE(sum(sh.quantity * COALESCE(sh.unit_cost, v.cost_price)), 0)::bigint AS cost,
                COALESCE(sum(sh.discount), 0)::bigint AS discount, count(*)::int AS rows,
                count(DISTINCT sh.variant_id)::int AS products, count(DISTINCT sh.sold_on)::int AS days
           FROM sales_history sh JOIN product_variants v ON v.id = sh.variant_id
          WHERE sh.sold_on BETWEEN $1::date AND $2::date AND ($3::uuid IS NULL OR sh.branch_id = $3)`,
        p,
      );
      const top = await rows(
        c,
        `SELECT v.id, v.full_name, sum(sh.quantity)::bigint AS units, sum(sh.revenue)::bigint AS revenue,
                sum(sh.revenue - sh.quantity * COALESCE(sh.unit_cost, v.cost_price))::bigint AS profit
           FROM sales_history sh JOIN product_variants v ON v.id = sh.variant_id
          WHERE sh.sold_on BETWEEN $1::date AND $2::date AND ($3::uuid IS NULL OR sh.branch_id = $3)
          GROUP BY v.id, v.full_name ORDER BY sum(sh.revenue) DESC LIMIT 200`,
        p,
      );
      const n = (x: unknown) => Number(x);
      return {
        from: q.from,
        to: q.to,
        units: n(t.units),
        revenue: n(t.revenue),
        profit: n(t.revenue) - n(t.cost),
        discount: n(t.discount),
        rows: t.rows,
        products: t.products,
        days: t.days,
        top: top.map((r: any) => ({ id: r.id, name: r.full_name, units: n(r.units), revenue: n(r.revenue), profit: n(r.profit) })),
      };
    });
  }
}

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly svc: AnalyticsService) {}

  @Get('products')
  @RequirePermissions('report.view')
  products(@CurrentUser() u: AuthUser, @Query() q: { q?: string; groupId?: string; branchId?: string; days?: string }) {
    return this.svc.products(u, q);
  }

  @Get('period')
  @RequirePermissions('report.view')
  period(@CurrentUser() u: AuthUser, @Query() q: { from?: string; to?: string; branchId?: string }) {
    return this.svc.period(u, q);
  }
}

@Module({ controllers: [AnalyticsController], providers: [AnalyticsService] })
export class AnalyticsModule {}
