import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/auth-user';
import { Db, one, rows, scopedBranch } from '../common/db.service';
import { imageExpr } from '../catalog/catalog.service';

const TODAY = `(now() AT TIME ZONE 'Asia/Baku')::date`;

@Injectable()
export class DashboardService {
  constructor(private readonly db: Db) {}

  summary(u: AuthUser, q: { branchId?: string; days?: string }) {
    const branch = scopedBranch(u, q.branchId);
    const days = Math.min(90, Math.max(7, Number(q.days) || 30));
    return this.db.tx(u, async (c) => {
      // Every figure covers the same complete days as the trend chart: the last `days` days before today.
      const kpi = await one(
        c,
        `SELECT COALESCE(sum(revenue), 0)::bigint AS revenue, COALESCE(sum(quantity), 0)::int AS units, COALESCE(sum(discount), 0)::bigint AS discount_given,
                (SELECT COALESCE(sum(revenue), 0)::bigint FROM sales_history WHERE ($1::uuid IS NULL OR branch_id = $1) AND sold_on >= ${TODAY} - $2::int * 2 AND sold_on < ${TODAY} - $2::int) AS revenue_prev,
                bool_or(source = 'demo') AS has_demo
           FROM sales_history WHERE ($1::uuid IS NULL OR branch_id = $1) AND sold_on >= ${TODAY} - $2::int AND sold_on < ${TODAY}`,
        [branch, days],
      );
      const series = await rows(
        c,
        `SELECT d::date::text AS day, COALESCE(sum(sh.revenue), 0)::bigint AS revenue, COALESCE(sum(sh.discount), 0)::bigint AS discount, COALESCE(sum(sh.quantity), 0)::int AS units
           FROM generate_series((${TODAY} - $2::int)::timestamp, (${TODAY} - 1)::timestamp, interval '1 day') d
           LEFT JOIN sales_history sh ON sh.sold_on = d::date AND ($1::uuid IS NULL OR sh.branch_id = $1)
          GROUP BY d ORDER BY d`,
        [branch, days],
      );
      const expiry = await one(
        c,
        `SELECT count(*) FILTER (WHERE dl <= 2)::int AS critical, count(*) FILTER (WHERE dl BETWEEN 3 AND 5)::int AS high,
                count(*) FILTER (WHERE dl BETWEEN 6 AND 10)::int AS medium, count(*) FILTER (WHERE dl BETWEEN 11 AND 21)::int AS low,
                COALESCE(sum(quantity_on_hand * purchase_price) FILTER (WHERE dl <= 5), 0)::bigint AS value_at_risk
           FROM (SELECT quantity_on_hand, purchase_price, expires_on - ${TODAY} AS dl FROM sellable_batches WHERE ($1::uuid IS NULL OR branch_id = $1)) t`,
        [branch],
      );
      const expiredStock = await one(
        c,
        `SELECT count(*)::int AS batches, COALESCE(sum(quantity_on_hand), 0)::int AS units FROM product_batches WHERE status = 'expired' AND quantity_on_hand > 0 AND ($1::uuid IS NULL OR branch_id = $1)`,
        [branch],
      );
      const discounts = await one(
        c,
        `SELECT count(*) FILTER (WHERE status = 'proposed')::int AS proposed, count(*) FILTER (WHERE status = 'approved')::int AS active,
                COALESCE(sum(expected_profit - baseline_profit) FILTER (WHERE status = 'approved'), 0)::bigint AS protected_profit,
                COALESCE(avg(discount_pct) FILTER (WHERE status = 'approved'), 0)::float AS avg_pct
           FROM discount_proposals WHERE ($1::uuid IS NULL OR branch_id = $1) AND created_at > now() - make_interval(days => $2)`,
        [branch, days],
      );
      const categories = await rows(
        c,
        `SELECT COALESCE(top.name, cat.name, '—') AS name, sum(sh.revenue)::bigint AS revenue FROM sales_history sh JOIN product_variants v ON v.id = sh.variant_id JOIN products p ON p.id = v.product_id
           LEFT JOIN categories cat ON cat.id = p.category_id LEFT JOIN categories top ON top.id = cat.parent_id
          WHERE ($1::uuid IS NULL OR sh.branch_id = $1) AND sh.sold_on >= ${TODAY} - $2::int AND sh.sold_on < ${TODAY} GROUP BY 1 ORDER BY revenue DESC`,
        [branch, days],
      );
      const branches = await rows(
        c,
        `SELECT br.id, br.name, br.code, COALESCE(sum(sh.revenue), 0)::bigint AS revenue,
                (SELECT count(*)::int FROM sellable_batches sb WHERE sb.branch_id = br.id AND sb.expires_on - ${TODAY} <= 5) AS near_expiry
           FROM branches br LEFT JOIN sales_history sh ON sh.branch_id = br.id AND sh.sold_on >= ${TODAY} - $2::int AND sh.sold_on < ${TODAY}
          WHERE br.deleted_at IS NULL AND ($1::uuid IS NULL OR br.id = $1) GROUP BY br.id ORDER BY revenue DESC`,
        [branch, days],
      );
      const top = await rows(
        c,
        `SELECT v.id, v.full_name, v.sku, sum(sh.quantity)::int AS units, sum(sh.revenue)::bigint AS revenue
           FROM sales_history sh JOIN product_variants v ON v.id = sh.variant_id
          WHERE ($1::uuid IS NULL OR sh.branch_id = $1) AND sh.sold_on >= ${TODAY} - $2::int AND sh.sold_on < ${TODAY} GROUP BY v.id ORDER BY revenue DESC LIMIT 6`,
        [branch, days],
      );
      const urgent = await rows(
        c,
        `SELECT sb.id, v.full_name, sb.lot_number, sb.quantity_on_hand, sb.expires_on, sb.expires_on - ${TODAY} AS days_left, br.name AS branch_name,
                (SELECT dp.discount_pct::float FROM discount_proposals dp WHERE dp.batch_id = sb.id AND dp.status IN ('proposed','approved') ORDER BY dp.created_at DESC LIMIT 1) AS discount_pct
           FROM sellable_batches sb JOIN product_variants v ON v.id = sb.variant_id JOIN branches br ON br.id = sb.branch_id
          WHERE ($1::uuid IS NULL OR sb.branch_id = $1) AND sb.expires_on - ${TODAY} <= 5 ORDER BY sb.expires_on LIMIT 8`,
        [branch],
      );
      const pending = await one(
        c,
        `SELECT count(*) FILTER (WHERE kind = 'stock_removal')::int AS removals, count(*) FILTER (WHERE kind = 'transfer')::int AS transfers,
                count(*) FILTER (WHERE kind = 'campaign')::int AS campaigns, count(*)::int AS total
           FROM approval_requests WHERE status = 'pending' AND ($1::uuid IS NULL OR branch_id = $1 OR branch_id IS NULL)`,
        [branch],
      );
      const alerts = await one(
        c,
        `SELECT count(*)::int AS open FROM security_alerts WHERE state = 'open' AND ($1::uuid IS NULL OR branch_id = $1)`,
        [branch],
      );
      // ── added for the redesigned dashboard (mockups 2026-12-11) ──
      const seriesPrev = await rows(
        c,
        `SELECT d::date::text AS day, COALESCE(sum(sh.revenue), 0)::bigint AS revenue
           FROM generate_series((${TODAY} - $2::int * 2)::timestamp, (${TODAY} - $2::int - 1)::timestamp, interval '1 day') d
           LEFT JOIN sales_history sh ON sh.sold_on = d::date AND ($1::uuid IS NULL OR sh.branch_id = $1)
          GROUP BY d ORDER BY d`,
        [branch, days],
      );
      // Daily gross profit (at the cost stored on each sale) and write-off value, for the indicator sparklines.
      const daily = await rows(
        c,
        `SELECT d::date::text AS day,
                COALESCE((SELECT sum(sh.revenue - sh.quantity * COALESCE(sh.unit_cost, v.cost_price, 0)) FROM sales_history sh JOIN product_variants v ON v.id = sh.variant_id
                           WHERE sh.sold_on = d::date AND ($1::uuid IS NULL OR sh.branch_id = $1)), 0)::bigint AS profit,
                COALESCE((SELECT sum(-sm.quantity * pb.purchase_price) FROM stock_movements sm JOIN product_batches pb ON pb.id = sm.batch_id
                           WHERE sm.movement_type IN ('write_off', 'removal') AND (sm.created_at AT TIME ZONE 'Asia/Baku')::date = d::date AND ($1::uuid IS NULL OR sm.branch_id = $1)), 0)::bigint AS waste,
                -- Sellable stock at the end of the day: today's stock minus every later movement (append-only log).
                GREATEST(0, COALESCE((SELECT sum(quantity_on_hand) FROM sellable_batches WHERE ($1::uuid IS NULL OR branch_id = $1)), 0)
                  - COALESCE((SELECT sum(sm.quantity) FROM stock_movements sm JOIN product_batches pb ON pb.id = sm.batch_id
                               WHERE pb.status IN ('active', 'discounted') AND (sm.created_at AT TIME ZONE 'Asia/Baku')::date > d::date
                                 AND ($1::uuid IS NULL OR sm.branch_id = $1)), 0))::int AS stock_end,
                (SELECT count(*) FROM discount_proposals dp WHERE (dp.created_at AT TIME ZONE 'Asia/Baku')::date = d::date
                   AND ($1::uuid IS NULL OR dp.branch_id = $1))::int AS proposals,
                COALESCE((SELECT sum(dp.expected_profit - dp.baseline_profit) FROM discount_proposals dp
                           WHERE dp.status = 'approved' AND (dp.created_at AT TIME ZONE 'Asia/Baku')::date = d::date
                             AND ($1::uuid IS NULL OR dp.branch_id = $1)), 0)::bigint AS protected
           FROM generate_series((${TODAY} - $2::int * 2)::timestamp, (${TODAY} - 1)::timestamp, interval '1 day') d ORDER BY d`,
        [branch, days],
      );
      // Stock now, and stock at the start of the period (now minus every movement since then; movements are append-only).
      const stock = await one(
        c,
        `SELECT COALESCE((SELECT sum(quantity_on_hand) FROM sellable_batches WHERE ($1::uuid IS NULL OR branch_id = $1)), 0)::int AS units,
                COALESCE((SELECT count(*) FROM sellable_batches WHERE ($1::uuid IS NULL OR branch_id = $1)), 0)::int AS batches,
                COALESCE((SELECT sum(sm.quantity) FROM stock_movements sm JOIN product_batches pb ON pb.id = sm.batch_id
                           WHERE sm.created_at > now() - make_interval(days => $2) AND pb.status IN ('active', 'discounted') AND ($1::uuid IS NULL OR sm.branch_id = $1)), 0)::int AS change`,
        [branch, days],
      );
      const proposalsTrend = await one(
        c,
        `SELECT count(*) FILTER (WHERE created_at > now() - make_interval(days => $2))::int AS now,
                count(*) FILTER (WHERE created_at <= now() - make_interval(days => $2) AND created_at > now() - make_interval(days => $2 * 2))::int AS prev,
                COALESCE(sum(expected_profit - baseline_profit) FILTER (WHERE status = 'approved' AND created_at <= now() - make_interval(days => $2) AND created_at > now() - make_interval(days => $2 * 2)), 0)::bigint AS protected_prev,
                count(*) FILTER (WHERE status = 'proposed')::int AS open
           FROM discount_proposals WHERE ($1::uuid IS NULL OR branch_id = $1)`,
        [branch, days],
      );
      const branchPrev = await rows(
        c,
        `SELECT branch_id AS id, sum(revenue)::bigint AS revenue FROM sales_history
          WHERE ($1::uuid IS NULL OR branch_id = $1) AND sold_on >= ${TODAY} - $2::int * 2 AND sold_on < ${TODAY} - $2::int GROUP BY branch_id`,
        [branch, days],
      );
      const prevById = new Map(branchPrev.map((r: any) => [r.id, Number(r.revenue)]));
      for (const b of branches as any[]) b.revenue_prev = prevById.get(b.id) ?? 0;
      const nearExpiry = await rows(
        c,
        `SELECT sb.id, sb.variant_id, v.full_name, ${imageExpr('v')} AS image_url, sb.lot_number, sb.quantity_on_hand, sb.expires_on, sb.expires_on - ${TODAY} AS days_left, br.name AS branch_name
           FROM sellable_batches sb JOIN product_variants v ON v.id = sb.variant_id JOIN branches br ON br.id = sb.branch_id
          WHERE ($1::uuid IS NULL OR sb.branch_id = $1) AND sb.expires_on - ${TODAY} BETWEEN 1 AND 10 ORDER BY sb.expires_on, sb.quantity_on_hand DESC LIMIT 6`,
        [branch],
      );
      const recommendations = await rows(
        c,
        `SELECT dp.id, dp.batch_id, dp.variant_id, v.full_name, ${imageExpr('v')} AS image_url, pb.lot_number, pb.quantity_on_hand, pb.expires_on - ${TODAY} AS days_left, br.name AS branch_name,
                dp.discount_pct::float, dp.current_price, dp.proposed_price, dp.expected_profit, dp.baseline_profit, dp.expected_waste, dp.confidence, dp.status
           FROM discount_proposals dp JOIN product_batches pb ON pb.id = dp.batch_id JOIN product_variants v ON v.id = dp.variant_id JOIN branches br ON br.id = dp.branch_id
          WHERE dp.status IN ('proposed', 'approved') AND v.deleted_at IS NULL AND pb.status IN ('active', 'discounted') AND pb.quantity_on_hand > 0 AND ($1::uuid IS NULL OR dp.branch_id = $1)
          ORDER BY (dp.status = 'proposed') DESC, (dp.expected_profit - dp.baseline_profit) DESC LIMIT 6`,
        [branch],
      );
      const security = await one(
        c,
        `SELECT count(*) FILTER (WHERE event = 'otp_ok' AND created_at > now() - interval '24 hours')::int AS logins,
                count(*) FILTER (WHERE event = 'otp_ok' AND created_at <= now() - interval '24 hours' AND created_at > now() - interval '48 hours')::int AS logins_prev,
                count(*) FILTER (WHERE event IN ('password_fail', 'otp_fail', 'locked', 'otp_rate_limited') AND created_at > now() - interval '24 hours')::int AS failed,
                (SELECT count(*)::int FROM security_alerts WHERE created_at > now() - interval '24 hours' AND ($1::uuid IS NULL OR branch_id = $1)) AS suspicious,
                (SELECT count(*)::int FROM security_alerts WHERE created_at <= now() - interval '24 hours' AND created_at > now() - interval '48 hours' AND ($1::uuid IS NULL OR branch_id = $1)) AS suspicious_prev
           FROM login_events WHERE created_at > now() - interval '48 hours'`,
        [branch],
      );
      return {
        days,
        kpi,
        series,
        seriesPrev,
        daily,
        stock,
        proposalsTrend,
        expiry,
        expiredStock,
        discounts,
        categories,
        branches,
        top,
        urgent,
        nearExpiry,
        recommendations,
        security,
        pending,
        alerts,
        protectedProfitIsEstimate: true,
      };
    });
  }
}

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly svc: DashboardService) {}

  @Get('summary')
  @RequirePermissions('inventory.view')
  summary(@CurrentUser() u: AuthUser, @Query() q: { branchId?: string; days?: string }) {
    return this.svc.summary(u, q);
  }
}

@Module({ controllers: [DashboardController], providers: [DashboardService] })
export class DashboardModule {}
