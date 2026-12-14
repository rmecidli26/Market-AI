import { BadRequestException, Body, Controller, Get, HttpCode, Injectable, Module, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { DEFAULT_ELASTICITY } from '../ai/ai.service';
import { AuditService } from '../audit/audit.service';
import { imageExpr } from '../catalog/catalog.service';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/auth-user';
import { Db, one, rows } from '../common/db.service';
import { parse } from '../common/http';

const TODAY = `(now() AT TIME ZONE 'Asia/Baku')::date`;
const roundTo5 = (n: number) => Math.round(n / 5) * 5;
const floorTo5 = (n: number) => Math.floor(n / 5) * 5;

/**
 * The two price policies the company sets itself:
 *  - the highest discount the AI may propose per category (the AI also suggests values);
 *  - a markup on cost for newly received products that still have a long shelf life.
 */
@Injectable()
export class PricingService {
  constructor(private readonly db: Db, private readonly audit: AuditService) {}

  // ───────────────────────── discount limits per category ─────────────────────────

  /** Categories with their current limit and the limit the AI suggests from shelf life and margin. */
  limits(u: AuthUser) {
    return this.db.tx(u, async (c) => {
      const list = await rows(
        c,
        `SELECT cat.id, cat.name, cat.parent_id, cat.max_discount_pct::float AS max_discount_pct,
                count(DISTINCT v.id)::int AS products,
                avg(v.shelf_life_days)::float AS shelf_days,
                avg(CASE WHEN v.selling_price > 0 AND v.cost_price > 0 THEN (v.selling_price - v.cost_price)::float / v.selling_price END)::float AS margin,
                (SELECT count(*)::int FROM discount_proposals dp JOIN product_variants pv ON pv.id = dp.variant_id JOIN products pp ON pp.id = pv.product_id
                  WHERE dp.status = 'proposed' AND pp.category_id = cat.id AND dp.discount_pct > cat.max_discount_pct) AS over_limit
           FROM categories cat
           LEFT JOIN categories ch ON ch.parent_id = cat.id
           LEFT JOIN products p ON p.category_id = cat.id OR p.category_id = ch.id
           LEFT JOIN product_variants v ON v.product_id = p.id AND v.deleted_at IS NULL
          GROUP BY cat.id ORDER BY cat.name`,
      );
      return list.map((r: any) => {
        const days = r.shelf_days ?? 90;
        // Shorter shelf life → a deeper discount is justified; it can never eat the whole margin.
        const tier = days <= 7 ? 60 : days <= 21 ? 55 : days <= 45 ? 45 : days <= 120 ? 35 : 30;
        const marginCap = r.margin != null && r.margin > 0 ? Math.max(10, floorTo5(r.margin * 100 * 0.9)) : 50;
        const suggested = Math.max(10, Math.min(60, Math.min(tier, marginCap)));
        return {
          id: r.id,
          name: r.name,
          parent_id: r.parent_id,
          max_discount_pct: r.max_discount_pct,
          suggested_pct: suggested,
          products: r.products,
          shelf_days: r.shelf_days == null ? null : Math.round(r.shelf_days),
          margin_pct: r.margin == null ? null : Math.round(r.margin * 1000) / 10,
          over_limit: r.over_limit,
        };
      });
    });
  }

  /**
   * Saves new limits. Open AI proposals above a new limit are lowered to it (price recomputed from the same
   * current price), so what the manager sees always respects the limit. Discounts that are already approved
   * and running are not touched; they are counted and reported.
   */
  saveLimits(u: AuthUser, items: { id: string; maxDiscountPct: number }[]) {
    return this.db.tx(u, async (c) => {
      const before = await rows(c, `SELECT id, name, max_discount_pct::float AS pct FROM categories WHERE id = ANY($1::uuid[])`, [items.map((i) => i.id)]);
      const prev = new Map(before.map((r: any) => [r.id, r]));
      const changed: { id: string; name: string; from: number; to: number }[] = [];
      let capped = 0;
      for (const it of items) {
        const old = prev.get(it.id);
        if (!old || Number(old.pct) === it.maxDiscountPct) continue;
        await c.query(`UPDATE categories SET max_discount_pct = $2 WHERE id = $1`, [it.id, it.maxDiscountPct]);
        changed.push({ id: it.id, name: old.name, from: Number(old.pct), to: it.maxDiscountPct });
        const r = await c.query(
          `UPDATE discount_proposals dp
              SET discount_pct = $2,
                  proposed_price = round(dp.current_price * (1 - $2::numeric / 100)),
                  below_cost = round(dp.current_price * (1 - $2::numeric / 100)) < (SELECT cost_price FROM product_variants WHERE id = dp.variant_id)
            FROM product_variants v JOIN products p ON p.id = v.product_id
           WHERE dp.variant_id = v.id AND p.category_id = $1 AND dp.status = 'proposed' AND dp.discount_pct > $2`,
          [it.id, it.maxDiscountPct],
        );
        capped += r.rowCount ?? 0;
      }
      const running = await one(
        c,
        `SELECT count(*)::int AS n FROM discount_proposals dp JOIN product_variants v ON v.id = dp.variant_id JOIN products p ON p.id = v.product_id
          JOIN categories cat ON cat.id = p.category_id
          WHERE dp.status = 'approved' AND (dp.valid_to IS NULL OR dp.valid_to > now()) AND dp.discount_pct > cat.max_discount_pct`,
      );
      if (changed.length)
        await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: 'pricing.limits_updated', entityType: 'categories', metadata: { changed, cappedProposals: capped } });
      return { changed: changed.length, cappedProposals: capped, runningAbove: running?.n ?? 0 };
    });
  }

  // ───────────────────────── markup on new, long-dated stock ─────────────────────────

  async markup(u: AuthUser, q: { pct?: string }) {
    return this.db.tx(u, async (c) => {
      await c.query(`INSERT INTO company_settings (company_id) VALUES ($1) ON CONFLICT DO NOTHING`, [u.companyId]);
      const s = await one(c, `SELECT markup_pct::float AS pct, markup_min_days AS min_days FROM company_settings WHERE company_id = $1`, [u.companyId]);
      const pct = q.pct !== undefined && q.pct !== '' && Number.isFinite(Number(q.pct)) ? Math.min(300, Math.max(0, Number(q.pct))) : Number(s.pct);
      const list = await rows(
        c,
        `SELECT v.id, v.full_name, v.sku, v.cost_price::bigint AS cost, v.selling_price::bigint AS price, ${imageExpr('v')} AS image_url,
                COALESCE(cat.name, '—') AS category,
                min(sb.expires_on - ${TODAY})::int AS min_days, max(sb.expires_on - ${TODAY})::int AS max_days,
                sum(sb.quantity_on_hand)::int AS stock, max(sb.received_at) AS last_received,
                COALESCE((SELECT sum(sh.quantity) FROM sales_history sh WHERE sh.variant_id = v.id AND sh.sold_on >= ${TODAY} - 28 AND sh.sold_on < ${TODAY}), 0)::float / 28 AS daily
           FROM sellable_batches sb
           JOIN product_variants v ON v.id = sb.variant_id AND v.deleted_at IS NULL
           JOIN products p ON p.id = v.product_id LEFT JOIN categories cat ON cat.id = p.category_id
          GROUP BY v.id, cat.name
         HAVING max(sb.received_at) >= now() - interval '30 days'
          ORDER BY min(sb.expires_on - ${TODAY}) DESC, v.full_name`,
      );
      let tooClose = 0;
      let alreadyHigh = 0;
      const items: any[] = [];
      for (const r of list as any[]) {
        const cost = Number(r.cost);
        const price = Number(r.price);
        // Price is per product, so a product with ANY batch close to expiry is left alone (1-2 months left: never raise).
        if (r.min_days <= s.min_days) {
          tooClose++;
          continue;
        }
        if (!(cost > 0)) continue;
        const target = roundTo5(cost * (1 + pct / 100));
        if (target <= price) {
          alreadyHigh++;
          continue;
        }
        // AI decision: will the stock still sell out before it expires at the higher price?
        const rise = (target - price) / price;
        const demand = r.daily * Math.max(0.2, 1 + DEFAULT_ELASTICITY * rise);
        const coverDays = demand > 0 ? r.stock / demand : null;
        const budget = r.min_days * 0.7;
        const ai = r.daily <= 0 ? 'unknown' : coverDays! <= budget ? 'yes' : 'no';
        items.push({
          id: r.id, full_name: r.full_name, sku: r.sku, image_url: r.image_url, category: r.category,
          cost, price, new_price: target, rise_pct: Math.round(rise * 1000) / 10,
          days_left: r.min_days, stock: r.stock, daily_sales: Math.round(r.daily * 10) / 10,
          cover_days: coverDays == null ? null : Math.round(coverDays), ai,
        });
      }
      return { pct, savedPct: Number(s.pct), minDays: s.min_days, items, tooClose, alreadyHigh };
    });
  }

  saveMarkupSettings(u: AuthUser, b: { pct: number; minDays: number }) {
    return this.db.tx(u, async (c) => {
      const before = await one(c, `SELECT markup_pct::float AS pct, markup_min_days AS min_days FROM company_settings WHERE company_id = $1`, [u.companyId]);
      await c.query(
        `INSERT INTO company_settings (company_id, markup_pct, markup_min_days) VALUES ($1, $2, $3)
         ON CONFLICT (company_id) DO UPDATE SET markup_pct = $2, markup_min_days = $3, updated_at = now()`,
        [u.companyId, b.pct, b.minDays],
      );
      await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: 'pricing.markup_settings', entityType: 'company_settings', entityId: u.companyId, before, after: b });
      return { ok: true };
    });
  }

  /** Raises the shelf price of the chosen products to cost + markup. Every product is re-checked here. */
  applyMarkup(u: AuthUser, b: { pct: number; variantIds: string[] }) {
    return this.db.tx(u, async (c) => {
      const s = await one(c, `SELECT markup_min_days AS min_days FROM company_settings WHERE company_id = $1`, [u.companyId]);
      const minDays = s?.min_days ?? 60;
      const applied: { id: string; name: string; from: number; to: number }[] = [];
      const skipped: { id: string; name: string; reason: string }[] = [];
      for (const id of b.variantIds) {
        const v = await one(
          c,
          `SELECT v.id, v.full_name, v.cost_price::bigint AS cost, v.selling_price::bigint AS price,
                  (SELECT min(expires_on - ${TODAY}) FROM sellable_batches WHERE variant_id = v.id)::int AS min_days
             FROM product_variants v WHERE v.id = $1 AND v.deleted_at IS NULL FOR UPDATE`,
          [id],
        );
        if (!v) continue;
        if (v.min_days == null || v.min_days <= minDays) {
          skipped.push({ id, name: v.full_name, reason: `expires within ${minDays} days` });
          continue;
        }
        const target = roundTo5(Number(v.cost) * (1 + b.pct / 100));
        if (!(Number(v.cost) > 0) || target <= Number(v.price)) {
          skipped.push({ id, name: v.full_name, reason: 'price is already at or above cost + markup' });
          continue;
        }
        await c.query(`UPDATE product_variants SET selling_price = $2, updated_at = now() WHERE id = $1`, [id, target]);
        await c.query(`UPDATE price_history SET valid_to = now() WHERE variant_id = $1 AND valid_to IS NULL AND branch_id IS NULL AND source <> 'campaign'`, [id]);
        await c.query(`INSERT INTO price_history (company_id, variant_id, price, source, changed_by) VALUES ($1, $2, $3, 'manual', $4)`, [u.companyId, id, target, u.id]);
        applied.push({ id, name: v.full_name, from: Number(v.price), to: target });
      }
      if (applied.length)
        await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: 'pricing.markup_applied', entityType: 'product_variants', metadata: { pct: b.pct, count: applied.length, items: applied.slice(0, 200) } });
      return { applied: applied.length, skipped };
    });
  }
}

@Controller('pricing')
export class PricingController {
  constructor(private readonly svc: PricingService) {}

  @Get('limits')
  @RequirePermissions('discount.view')
  limits(@CurrentUser() u: AuthUser) {
    return this.svc.limits(u);
  }

  @Put('limits')
  @RequirePermissions('ai.configure')
  saveLimits(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ items: z.array(z.object({ id: z.string().uuid(), maxDiscountPct: z.number().min(0).max(90) })).min(1).max(500) }), body);
    return this.svc.saveLimits(u, b.items);
  }

  @Get('markup')
  @RequirePermissions('discount.view')
  markup(@CurrentUser() u: AuthUser, @Query() q: { pct?: string }) {
    return this.svc.markup(u, q);
  }

  @Put('markup/settings')
  @RequirePermissions('catalog.edit')
  saveMarkupSettings(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ pct: z.number().min(0).max(300), minDays: z.number().int().min(7).max(365) }), body);
    return this.svc.saveMarkupSettings(u, b);
  }

  @Post('markup/apply')
  @HttpCode(200)
  @RequirePermissions('catalog.edit')
  applyMarkup(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ pct: z.number().min(0).max(300), variantIds: z.array(z.string().uuid()).min(1).max(2000) }), body);
    if (b.variantIds.length === 0) throw new BadRequestException('No products chosen');
    return this.svc.applyMarkup(u, b);
  }
}

@Module({ controllers: [PricingController], providers: [PricingService] })
export class PricingModule {}
