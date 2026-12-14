import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../common/auth-user';
import { assertBranchAccess, Db, one, rows, scopedBranch, type Tx } from '../common/db.service';
import { imageExpr } from '../catalog/catalog.service';
import { todayBaku } from '../common/http';
import { NotifyService } from '../notify/notify.service';
import { estimateElasticity, forecast, type DailySale } from './forecast';
import { DEFAULT_CONFIG, infer, type FuzzyConfig } from './fuzzy';
import { holidayOn } from './holidays';
import { evaluatePrices } from './optimizer';

export const DEFAULT_ELASTICITY = -2;
/** Batches further than this from expiry are not analysed (urgency "very low" never discounts). */
/** Batches with this many days (or fewer) left are analysed: about a month, so early offers can start. */
export const ANALYSE_WITHIN_DAYS = 30;

export interface Analysis {
  batchId: string;
  branchId: string;
  variantId: string;
  product: string;
  imageUrl?: string | null;
  lot: string;
  daysLeft: number;
  stock: number;
  price: number;
  cost: number;
  discountPct: number;
  proposedPrice: number;
  intensity: number;
  confidence: 'high' | 'medium' | 'low';
  belowCost: boolean;
  expected: {
    units: number;
    unsold: number;
    revenue: number;
    profit: number;
    baselineProfit: number;
    waste: number;
  };
  explanation: Record<string, unknown>;
}

@Injectable()
export class AiService {
  private readonly log = new Logger(AiService.name);
  constructor(
    private readonly db: Db,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
  ) {}

  async activeConfig(c: Tx, companyId: string): Promise<{ version: number; config: FuzzyConfig }> {
    const r = await one(
      c,
      `SELECT version, config FROM ai_engine_configs WHERE company_id = $1 AND category_id IS NULL AND is_active ORDER BY version DESC LIMIT 1`,
      [companyId],
    );
    return r
      ? { version: r.version, config: { ...DEFAULT_CONFIG, ...r.config } }
      : { version: 0, config: DEFAULT_CONFIG };
  }

  getConfig(u: AuthUser) {
    return this.db.tx(u, async (c) => {
      const active = await this.activeConfig(c, u.companyId!);
      const history = await rows(
        c,
        `SELECT a.version, a.created_at, a.is_active, usr.full_name AS created_by FROM ai_engine_configs a LEFT JOIN users usr ON usr.id = a.created_by
                                      WHERE a.company_id = $1 AND a.category_id IS NULL ORDER BY a.version DESC LIMIT 20`,
        [u.companyId],
      );
      return { ...active, defaults: DEFAULT_CONFIG, history };
    });
  }

  saveConfig(u: AuthUser, cfg: FuzzyConfig) {
    validateConfig(cfg);
    return this.db.tx(u, async (c) => {
      const prev = await one(
        c,
        `SELECT COALESCE(max(version), 0) AS v FROM ai_engine_configs WHERE company_id = $1 AND category_id IS NULL`,
        [u.companyId],
      );
      const version = Number(prev.v) + 1;
      await c.query(
        `UPDATE ai_engine_configs SET is_active = false WHERE company_id = $1 AND category_id IS NULL`,
        [u.companyId],
      );
      await c.query(
        `INSERT INTO ai_engine_configs (company_id, version, config, created_by) VALUES ($1, $2, $3, $4)`,
        [u.companyId, version, JSON.stringify({ ...cfg, version: `v${version}` }), u.id],
      );
      await this.audit.record(c, {
        companyId: u.companyId,
        actorUserId: u.id,
        action: 'ai.config_saved',
        entityType: 'ai_engine_config',
        entityId: String(version),
        after: cfg,
      });
      return { version };
    });
  }

  /** Analyses one batch: forecast, fuzzy intensity, then the most profitable price inside the fuzzy window. */
  async analyse(
    c: Tx,
    companyId: string,
    batchId: string,
    cfgIn?: { version: number; config: FuzzyConfig },
    /** Forecast mode: judge the batch as it will be on this future day (YYYY-MM-DD), nothing is stored. */
    asOf?: string,
  ): Promise<Analysis | null> {
    const b0 = await one(
      c,
      `SELECT pb.id, pb.branch_id, pb.variant_id, pb.lot_number, pb.expires_on::text, pb.quantity_on_hand, pb.purchase_price, pb.status,
              v.full_name, ${imageExpr('v')} AS image_url, v.selling_price, v.cost_price, COALESCE(bi.local_price, v.selling_price) AS price,
              COALESCE(cat.max_discount_pct, 50)::float AS max_pct, cat.name AS category,
              (pb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date) AS days_left
         FROM product_batches pb JOIN product_variants v ON v.id = pb.variant_id JOIN products p ON p.id = v.product_id
         LEFT JOIN categories cat ON cat.id = p.category_id
         LEFT JOIN branch_inventory bi ON bi.branch_id = pb.branch_id AND bi.variant_id = pb.variant_id
        WHERE pb.id = $1 AND pb.company_id = $2 AND v.deleted_at IS NULL`,
      [batchId, companyId],
    );
    if (
      !b0 ||
      b0.days_left <= 0 ||
      b0.quantity_on_hand <= 0 ||
      !['active', 'discounted'].includes(b0.status)
    )
      return null;
    const { version, config } = cfgIn ?? (await this.activeConfig(c, companyId));
    const today = todayBaku();
    const shift = asOf ? Math.max(0, Math.round((Date.parse(asOf) - Date.parse(today)) / 86_400_000)) : 0;
    if (b0.days_left - shift <= 0) return null; // expires before that day
    const sales: DailySale[] = (
      await rows(
        c,
        `SELECT sold_on::text AS day, sum(quantity)::int AS quantity, (sum(revenue) / NULLIF(sum(quantity), 0))::bigint AS unit_price
                       FROM sales_history WHERE branch_id = $1 AND variant_id = $2 AND sold_on >= (now() AT TIME ZONE 'Asia/Baku')::date - 90 AND sold_on < (now() AT TIME ZONE 'Asia/Baku')::date
                      GROUP BY sold_on ORDER BY sold_on`,
        [b0.branch_id, b0.variant_id],
      )
    ).map((r) => ({ day: r.day, quantity: r.quantity, unitPrice: Number(r.unit_price ?? 0) }));
    // FEFO: earlier-expiring stock of the same product sells first and eats into the forecast.
    const ahead = await one(
      c,
      `SELECT COALESCE(sum(quantity_on_hand), 0)::int AS q FROM sellable_batches WHERE branch_id = $1 AND variant_id = $2 AND expires_on < $3`,
      [b0.branch_id, b0.variant_id, b0.expires_on],
    );
    let fc = forecast(sales, today, b0.days_left);
    let aheadQ = ahead.q;
    let b = b0;
    if (shift > 0) {
      // Until that day the shelf sells down (earlier batches first); what is left then is what must still sell.
      const daysLeft = b0.days_left - shift;
      const sold = forecast(sales, today, shift).unitsBeforeExpiry;
      const all = forecast(sales, today, shift + daysLeft);
      const left = Math.round(b0.quantity_on_hand - Math.max(0, sold - ahead.q));
      if (left <= 0) return null; // sold out before that day
      aheadQ = Math.max(0, Math.round(ahead.q - sold));
      fc = { ...all, unitsBeforeExpiry: Math.max(0, all.unitsBeforeExpiry - sold) };
      b = { ...b0, days_left: daysLeft, quantity_on_hand: left };
    }
    const demandForBatch = Math.max(0, fc.unitsBeforeExpiry - aheadQ);
    const pressure = b.quantity_on_hand / Math.max(0.5, demandForBatch);
    const peers = await one(
      c,
      `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY d) AS med FROM (
                                 SELECT branch_id, sum(quantity)::float / 28 AS d FROM sales_history WHERE variant_id = $1 AND sold_on >= (now() AT TIME ZONE 'Asia/Baku')::date - 28 GROUP BY branch_id) t`,
      [b.variant_id],
    );
    const demand = peers?.med > 0 ? fc.perDay / peers.med : 1;
    const hol = holidayOn(asOf ?? today);
    const price = Number(b.price);
    const cost = Number(b.cost_price || b.purchase_price);
    const margin = price > 0 ? (price - cost) / price : 0;
    const inputs = {
      urgency: b.days_left,
      pressure: r3(pressure),
      velocity: fc.velocityRatio,
      demand: r3(demand),
      margin: r3(margin),
      holiday: hol?.score ?? 0,
    };
    const fz = infer(config, inputs);
    const elasticity = estimateElasticity(sales);
    const e = elasticity ?? DEFAULT_ELASTICITY;
    const maxPct = Math.min(Number(b.max_pct), config.discountRange[1]);
    const [lo, hi] = config.discountRange;
    const target = fz.intensity < 0.1 ? 0 : Math.min(maxPct, lo + fz.intensity * (hi - lo));
    let discountPct = 0;
    let opt = evaluatePrices({
      price,
      cost,
      stock: b.quantity_on_hand,
      demandUnits: demandForBatch,
      elasticity: e,
      minPct: 0,
      maxPct: 0,
    });
    if (target > 0) {
      const windowLo = Math.max(lo, target - 10);
      const windowHi = Math.max(windowLo, Math.min(maxPct, target + 10));
      opt = evaluatePrices({
        price,
        cost,
        stock: b.quantity_on_hand,
        demandUnits: demandForBatch,
        elasticity: e,
        minPct: windowLo,
        maxPct: windowHi,
      });
      // Guardrail: a discount is only proposed when it beats keeping the full price (sales + avoided waste).
      discountPct = opt.best.discountPct;
    }
    const chosen =
      discountPct === 0
        ? opt.baseline
        : (opt.candidates.find((x) => x.discountPct === discountPct) ?? opt.baseline);
    const confidence: Analysis['confidence'] =
      fc.historyDays >= 56 && elasticity !== null
        ? 'high'
        : fc.historyDays >= 21
          ? 'medium'
          : 'low';
    const belowCost = chosen.price < cost;
    const transfer = await this.transferCheck(
      c,
      b,
      Math.max(0, Math.round(b.quantity_on_hand - demandForBatch)),
    );
    const reasons: string[] = fz.fired.slice(0, 3).map((f) => `${f.id}: ${f.note ?? f.then}`);
    if (hol && fz.fired.some((f) => f.id.startsWith('H')))
      reasons.unshift(`Bayram / Holiday: ${hol.name} (${hol.phase === 'during' ? 'davam edir / on now' : `${hol.daysTo} gün qalıb / in ${hol.daysTo} days`})`);
    if (target > 0 && discountPct === 0)
      reasons.push(
        'Fuzzy rules suggest a discount, but no price in the window beats the full price: monitor',
      );
    if (elasticity === null)
      reasons.push(
        `Elasticity assumed ${DEFAULT_ELASTICITY} (not enough price variation in history)`,
      );
    if (belowCost) reasons.push('Proposed price is below cost: needs price.approve_below_cost');
    if (transfer)
      reasons.push(
        `Transfer option: ${transfer.branchName} could sell about ${transfer.quantity} units`,
      );
    return {
      batchId: b.id,
      branchId: b.branch_id,
      variantId: b.variant_id,
      product: b.full_name,
      imageUrl: b.image_url ?? null,
      lot: b.lot_number,
      daysLeft: b.days_left,
      stock: b.quantity_on_hand,
      price,
      cost,
      discountPct,
      proposedPrice: chosen.price,
      intensity: fz.intensity,
      confidence,
      belowCost,
      expected: {
        units: chosen.expectedUnits,
        unsold: chosen.expectedUnsold,
        revenue: chosen.revenue,
        profit: chosen.profit,
        baselineProfit: opt.baseline.profit,
        waste: chosen.wasteLoss,
      },
      explanation: {
        engine: config.version ?? `v${version}`,
        inputs,
        forecast: { ...fc, demandForBatch: r3(demandForBatch), stockAhead: aheadQ },
        holiday: hol,
        memberships: fz.memberships,
        firedRules: fz.fired,
        elasticity: { value: e, estimated: elasticity !== null },
        fuzzyTargetPct: r3(target),
        categoryMaxPct: Number(b.max_pct),
        category: b.category,
        optimiser: { baseline: opt.baseline, candidates: opt.candidates, chosen },
        transfer,
        reasons,
      },
    };
  }

  /** Another branch with spare demand for this product, after its own stock, net of an assumed transport cost. */
  private async transferCheck(c: Tx, b: any, surplus: number) {
    if (surplus < 5 || b.days_left < 3) return null;
    const cands = await rows(
      c,
      `SELECT br.id, br.name, COALESCE(s.per_day, 0) AS per_day, COALESCE(st.q, 0) AS stock
         FROM branches br
         LEFT JOIN (SELECT branch_id, sum(quantity)::float / 28 AS per_day FROM sales_history WHERE variant_id = $2 AND sold_on >= (now() AT TIME ZONE 'Asia/Baku')::date - 28 GROUP BY branch_id) s ON s.branch_id = br.id
         LEFT JOIN (SELECT branch_id, sum(quantity_on_hand)::int AS q FROM sellable_batches WHERE variant_id = $2 GROUP BY branch_id) st ON st.branch_id = br.id
        WHERE br.id <> $1 AND br.status = 'active' AND br.deleted_at IS NULL`,
      [b.branch_id, b.variant_id],
    );
    let best: any = null;
    for (const x of cands) {
      const room = Math.floor(x.per_day * (b.days_left - 1) - x.stock);
      const qty = Math.min(surplus, room);
      if (qty >= 5 && (!best || qty > best.quantity))
        best = { branchId: x.id, branchName: x.name, quantity: qty, perDay: r3(x.per_day) };
    }
    if (!best) return null;
    const transportCost = 500; // 5 AZN assumed per transfer until the company configures a value
    const gain = Math.round(
      best.quantity * Number(b.cost_price || b.purchase_price) - transportCost,
    );
    return gain > 0 ? { ...best, transportCostAssumed: transportCost, expectedGain: gain } : null;
  }

  async store(
    c: Tx,
    companyId: string,
    a: Analysis,
    campaignId: string | null = null,
  ): Promise<string> {
    await c.query(
      `UPDATE discount_proposals SET status = 'superseded' WHERE batch_id = $1 AND status = 'proposed'`,
      [a.batchId],
    );
    const r = await one(
      c,
      `INSERT INTO discount_proposals (company_id, branch_id, batch_id, variant_id, campaign_id, current_price, proposed_price, discount_pct, intensity, confidence, below_cost,
                                       expected_units, expected_unsold, expected_revenue, expected_profit, baseline_profit, expected_waste, explanation, engine_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19) RETURNING id`,
      [
        companyId,
        a.branchId,
        a.batchId,
        a.variantId,
        campaignId,
        a.price,
        a.proposedPrice,
        a.discountPct,
        a.intensity,
        a.confidence,
        a.belowCost,
        a.expected.units,
        a.expected.unsold,
        a.expected.revenue,
        a.expected.profit,
        a.expected.baselineProfit,
        a.expected.waste,
        JSON.stringify(a.explanation),
        String(a.explanation.engine),
      ],
    );
    return r.id;
  }

  /** Analyses every sellable batch near expiry in scope and stores a proposal where a discount is advised. */
  run(u: AuthUser, q: { branchId?: string; groupId?: string }) {
    const branch = scopedBranch(u, q.branchId);
    return this.db.tx(u, async (c) => {
      const cfg = await this.activeConfig(c, u.companyId!);
      const batches = await rows(
        c,
        `SELECT sb.id FROM sellable_batches sb JOIN product_variants v ON v.id = sb.variant_id JOIN products p ON p.id = v.product_id
          WHERE sb.company_id = $4 AND ($1::uuid IS NULL OR sb.branch_id = $1) AND ($2::uuid IS NULL OR p.group_id = $2)
            AND sb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date <= $3
            AND NOT EXISTS (SELECT 1 FROM discount_proposals dp WHERE dp.batch_id = sb.id AND dp.status = 'approved')
          ORDER BY sb.expires_on`,
        [branch, q.groupId || null, ANALYSE_WITHIN_DAYS, u.companyId],
      );
      let proposed = 0;
      let monitored = 0;
      let failed = 0;
      let firstError: string | null = null;
      for (const { id } of batches) {
        // One bad batch must not undo the whole run: each one gets its own savepoint.
        await c.query('SAVEPOINT ai_batch');
        try {
          const a = await this.analyse(c, u.companyId!, id, cfg);
          if (a) {
            if (a.discountPct > 0) {
              await this.store(c, u.companyId!, a);
              proposed++;
            } else {
              // Conditions changed: an older open proposal for this batch no longer holds.
              await c.query(
                `UPDATE discount_proposals SET status = 'superseded' WHERE batch_id = $1 AND status = 'proposed'`,
                [id],
              );
              monitored++;
            }
          }
          await c.query('RELEASE SAVEPOINT ai_batch');
        } catch (e: any) {
          await c.query('ROLLBACK TO SAVEPOINT ai_batch');
          failed++;
          firstError ??= String(e?.message ?? e).slice(0, 200);
          this.log.error(`AI analysis failed for batch ${id}: ${e?.message ?? e}`);
        }
      }
      if (proposed > 0) {
        // A notification problem must not lose the proposals that were just stored.
        await c.query('SAVEPOINT ai_notify');
        try {
          await this.notify.toPermission(
            c,
            u.companyId!,
            'discount.approve',
            {
              kind: 'ai_proposals',
              title: `AI: ${proposed} yeni endirim təklifi / new discount proposals`,
              link: '/discounts',
            },
            branch,
          );
          await c.query('RELEASE SAVEPOINT ai_notify');
        } catch (e: any) {
          await c.query('ROLLBACK TO SAVEPOINT ai_notify');
          this.log.error(`AI notification failed: ${e?.message ?? e}`);
        }
      }
      await this.audit.record(c, {
        companyId: u.companyId,
        branchId: branch,
        actorUserId: u.id,
        action: 'ai.run',
        entityType: 'discount_proposal',
        metadata: { analysed: batches.length, proposed, monitored, failed },
      });
      return { analysed: batches.length, proposed, monitored, failed, firstError };
    });
  }

  /** Read-only simulation for one batch (nothing stored). */
  simulate(u: AuthUser, batchId: string) {
    return this.db.tx(u, async (c) => {
      const b = await one(c, `SELECT branch_id FROM product_batches WHERE id = $1`, [batchId]);
      if (!b) throw new NotFoundException();
      assertBranchAccess(u, b.branch_id);
      const a = await this.analyse(c, u.companyId!, batchId);
      if (!a)
        throw new BadRequestException('This batch is not sellable (expired, empty or blocked)');
      return a;
    });
  }

  proposals(u: AuthUser, q: { status?: string; branchId?: string }) {
    const branch = scopedBranch(u, q.branchId);
    return this.db.tx(u, (c) =>
      rows(
        c,
        `SELECT dp.id, dp.batch_id, dp.branch_id, br.name AS branch_name, dp.variant_id, v.full_name, v.sku, pb.lot_number, pb.expires_on, pb.quantity_on_hand,
                (pb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date) AS days_left, g.name AS group_name,
                dp.current_price, dp.proposed_price, dp.discount_pct::float, dp.intensity::float, dp.confidence, dp.below_cost,
                COALESCE(NULLIF(v.cost_price, 0), pb.purchase_price, 0) AS cost_price, ${imageExpr('v')} AS image_url,
                dp.expected_units::float, dp.expected_unsold::float, dp.expected_revenue, dp.expected_profit, dp.baseline_profit, dp.expected_waste,
                dp.explanation, dp.status, dp.campaign_id, dp.created_at, dp.decided_at, d.full_name AS decided_name, dp.decision_note
           FROM discount_proposals dp JOIN product_batches pb ON pb.id = dp.batch_id JOIN branches br ON br.id = dp.branch_id
           JOIN product_variants v ON v.id = dp.variant_id JOIN products p ON p.id = v.product_id JOIN product_groups g ON g.id = p.group_id
           LEFT JOIN users d ON d.id = dp.decided_by
          WHERE v.deleted_at IS NULL AND ($1::text IS NULL OR dp.status = $1) AND ($2::uuid IS NULL OR dp.branch_id = $2)
          ORDER BY (dp.status = 'proposed') DESC, pb.expires_on, dp.created_at DESC LIMIT 500`,
        [q.status || null, branch],
      ),
    );
  }

  /**
   * Content of today's journal. About `size` products, picked by how close they are to expiry:
   *   80% from the critical group (2 days or less), 15% from the high group (3-5 days), 5% from medium and low (6-21 days).
   * Products the AI has priced (open or approved proposals) come first inside each group; medium/low products without a
   * proposal get a modest default discount (kept under the category limit and never below cost). When a group has too few
   * products, the gap is filled from the next group. Nothing is stored. One entry per product (its earliest batch).
   * Branch accounts only ever see their own branch.
   */
  journal(u: AuthUser, q: { branchId?: string; size?: string }) {
    const branch = scopedBranch(u, q.branchId);
    const size = Math.min(90, Math.max(9, Math.round(Number(q.size) || 36)));
    return this.db.tx(u, async (c) => {
      const list = await rows(
        c,
        `WITH cand AS (
           SELECT DISTINCT ON (sb.variant_id) sb.id AS batch_id, sb.branch_id, sb.variant_id, sb.quantity_on_hand, sb.purchase_price,
                  (sb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date)::int AS days_left
             FROM sellable_batches sb
            WHERE ($1::uuid IS NULL OR sb.branch_id = $1) AND sb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date <= 21
            ORDER BY sb.variant_id, sb.expires_on, sb.quantity_on_hand DESC
         )
         SELECT c.batch_id, c.branch_id, br.name AS branch_name, c.variant_id, c.days_left, c.quantity_on_hand,
                v.full_name, v.sku, g.name AS group_name, ${imageExpr('v')} AS image_url,
                COALESCE(bi.local_price, v.selling_price)::bigint AS price,
                COALESCE(NULLIF(v.cost_price, 0), c.purchase_price, 0)::bigint AS cost,
                COALESCE(cat.max_discount_pct, 50)::float AS max_pct,
                dp.id AS proposal_id, dp.discount_pct::float AS dp_pct, dp.proposed_price AS dp_price, dp.current_price AS dp_current, dp.status AS dp_status
           FROM cand c
           JOIN product_variants v ON v.id = c.variant_id JOIN products p ON p.id = v.product_id JOIN product_groups g ON g.id = p.group_id
           JOIN branches br ON br.id = c.branch_id
           LEFT JOIN categories cat ON cat.id = p.category_id
           LEFT JOIN branch_inventory bi ON bi.branch_id = c.branch_id AND bi.variant_id = c.variant_id
           LEFT JOIN LATERAL (
             SELECT d.id, d.discount_pct, d.proposed_price, d.current_price, d.status FROM discount_proposals d
              WHERE d.batch_id = c.batch_id AND d.status IN ('proposed', 'approved')
              ORDER BY (d.status = 'approved') DESC, d.discount_pct DESC LIMIT 1) dp ON true`,
        [branch],
      );
      const defaultPct = { critical: 15, high: 10, medium: 10, low: 5 } as const;
      type Band = keyof typeof defaultPct;
      const bandOf = (d: number): Band => (d <= 2 ? 'critical' : d <= 5 ? 'high' : d <= 10 ? 'medium' : 'low');
      const items = [] as any[];
      for (const r of list as any[]) {
        const band = bandOf(r.days_left);
        let pct: number;
        let proposed: number;
        let current: number;
        let source: 'ai' | 'default';
        if (r.proposal_id) {
          pct = r.dp_pct;
          proposed = Number(r.dp_price);
          current = Number(r.dp_current);
          source = 'ai';
        } else {
          const price = Number(r.price);
          pct = Math.min(defaultPct[band], r.max_pct);
          proposed = Math.round((price * (1 - pct / 100)) / 5) * 5;
          current = price;
          source = 'default';
          if (!(price > 0) || (Number(r.cost) > 0 && proposed < Number(r.cost))) continue; // never below cost
        }
        if (!(pct > 0) || r.days_left <= 0) continue;
        items.push({
          id: r.proposal_id ?? r.batch_id, batch_id: r.batch_id, variant_id: r.variant_id, full_name: r.full_name, sku: r.sku,
          group_name: r.group_name, image_url: r.image_url, branch_id: r.branch_id, branch_name: r.branch_name,
          current_price: current, proposed_price: proposed, discount_pct: pct, days_left: r.days_left, quantity_on_hand: r.quantity_on_hand,
          status: r.proposal_id ? r.dp_status : 'suggested', band, source,
        });
      }
      const byBand = (b: Band) =>
        items.filter((i) => i.band === b).sort((a, b2) => Number(b2.source === 'ai') - Number(a.source === 'ai') || b2.discount_pct - a.discount_pct || a.days_left - b2.days_left);
      const pools: Record<Band, any[]> = { critical: byBand('critical'), high: byBand('high'), medium: byBand('medium'), low: byBand('low') };
      const available = { critical: pools.critical.length, high: pools.high.length, medium: pools.medium.length, low: pools.low.length };
      const quota = { critical: Math.round(size * 0.8), high: Math.round(size * 0.15), rest: 0 };
      quota.rest = Math.max(0, size - quota.critical - quota.high);
      const chosen: any[] = [];
      const take = (arr: any[], n: number) => chosen.push(...arr.splice(0, n));
      take(pools.critical, quota.critical);
      take(pools.high, quota.high);
      // The last 5% alternate between the medium and the low group.
      for (let i = 0; i < quota.rest && (pools.medium.length || pools.low.length); i++) take(i % 2 === 0 && pools.medium.length ? pools.medium : pools.low.length ? pools.low : pools.medium, 1);
      // Gaps are filled from what is left, most urgent group first.
      for (const b of ['critical', 'high', 'medium', 'low'] as Band[]) if (chosen.length < size) take(pools[b], size - chosen.length);
      chosen.sort((a, b) => String(a.group_name ?? '').localeCompare(String(b.group_name ?? '')) || b.discount_pct - a.discount_pct);
      const picked = { critical: 0, high: 0, medium: 0, low: 0 };
      for (const i of chosen) picked[i.band as Band]++;
      return {
        items: chosen,
        summary: { target: size, total: chosen.length, picked, available, fromAi: chosen.filter((i) => i.source === 'ai').length, fromDefault: chosen.filter((i) => i.source === 'default').length },
      };
    });
  }

  /** Records that the journal was printed or downloaded (the permission is checked by the controller). */
  journalExported(u: AuthUser, b: { branchId?: string | null; count: number; kind: 'print' | 'pdf' }) {
    return this.db.tx(u, async (c) => {
      await this.audit.record(c, { companyId: u.companyId, branchId: b.branchId ?? u.branchId ?? null, actorUserId: u.id, action: 'journal.exported', entityType: 'journal', metadata: { count: b.count, kind: b.kind } });
      return { ok: true };
    });
  }

  /**
   * Journal for a chosen day (for example Valentine's Day): the stock that will still be sellable that day but close to
   * expiry, with the discount the AI would advise then. A forecast only: nothing is stored or approved.
   */
  preview(u: AuthUser, q: { date?: string; branchId?: string }) {
    const date = String(q.date ?? '');
    const today = todayBaku();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))
      throw new BadRequestException('date must be YYYY-MM-DD');
    const ahead = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
    if (ahead < 0 || ahead > 400) throw new BadRequestException('date must be between today and 400 days ahead');
    const branch = scopedBranch(u, q.branchId);
    return this.db.tx(u, async (c) => {
      const cfg = await this.activeConfig(c, u.companyId!);
      const batches = await rows(
        c,
        `SELECT sb.id, g.name AS group_name FROM sellable_batches sb
           JOIN product_variants v ON v.id = sb.variant_id JOIN products p ON p.id = v.product_id JOIN product_groups g ON g.id = p.group_id
          WHERE sb.company_id = $1 AND ($2::uuid IS NULL OR sb.branch_id = $2)
            AND sb.expires_on > $3::date AND sb.expires_on <= $3::date + $4::int
          ORDER BY sb.expires_on LIMIT 800`,
        [u.companyId, branch, date, ANALYSE_WITHIN_DAYS],
      );
      const items: any[] = [];
      let failed = 0;
      for (const b of batches) {
        await c.query('SAVEPOINT ai_preview');
        try {
          const a = await this.analyse(c, u.companyId!, b.id, cfg, date);
          if (a && a.discountPct > 0)
            items.push({
              id: a.batchId, variant_id: a.variantId, full_name: a.product, group_name: b.group_name, image_url: a.imageUrl,
              current_price: a.price, proposed_price: a.proposedPrice, discount_pct: a.discountPct, days_left: a.daysLeft, status: 'forecast',
            });
          await c.query('RELEASE SAVEPOINT ai_preview');
        } catch (e: any) {
          await c.query('ROLLBACK TO SAVEPOINT ai_preview');
          failed++;
          this.log.error(`Forecast failed for batch ${b.id}: ${e?.message ?? e}`);
        }
      }
      return { date, analysed: batches.length, failed, items };
    });
  }

  events(u: AuthUser) {
    return this.db.tx(u, (c) =>
      rows(c, `SELECT id, event_date::text AS date, name, theme FROM journal_events ORDER BY event_date, created_at`),
    );
  }

  addEvent(u: AuthUser, b: { date: string; name: string; theme?: string | null }) {
    return this.db.tx(u, async (c) => {
      const r = await one(
        c,
        `INSERT INTO journal_events (company_id, event_date, name, theme, created_by) VALUES ($1, $2, $3, $4, $5)
         RETURNING id, event_date::text AS date, name, theme`,
        [u.companyId, b.date, b.name, b.theme ?? null, u.id],
      );
      await this.audit.record(c, {
        companyId: u.companyId, actorUserId: u.id, action: 'journal.event_added', entityType: 'journal_event', entityId: r.id,
        after: { date: b.date, name: b.name },
      });
      return r;
    });
  }

  removeEvent(u: AuthUser, id: string) {
    return this.db.tx(u, async (c) => {
      const r = await one(c, `DELETE FROM journal_events WHERE id = $1 RETURNING id, name`, [id]);
      if (!r) throw new NotFoundException();
      await this.audit.record(c, {
        companyId: u.companyId, actorUserId: u.id, action: 'journal.event_removed', entityType: 'journal_event', entityId: id,
        before: { name: r.name },
      });
      return { ok: true };
    });
  }

  /** Approving puts the discounted price live for this batch only, until it expires. */
  async applyApproval(c: Tx, u: AuthUser, p: any, source: 'manual' | 'campaign') {
    if (p.below_cost && !u.permissions.has('price.approve_below_cost'))
      throw new ForbiddenException({
        message: 'Price below cost needs price.approve_below_cost',
        missing: ['price.approve_below_cost'],
      });
    await c.query(
      `UPDATE discount_proposals SET status = 'approved', decided_by = $2, decided_at = now(), valid_from = now(),
              valid_to = ((SELECT expires_on FROM product_batches WHERE id = batch_id)::timestamp AT TIME ZONE 'Asia/Baku') WHERE id = $1`,
      [p.id, u.id],
    );
    await c.query(
      `UPDATE product_batches SET status = 'discounted' WHERE id = $1 AND status = 'active'`,
      [p.batch_id],
    );
    await c.query(
      `INSERT INTO price_history (company_id, branch_id, variant_id, price, source, campaign_id, changed_by) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [p.company_id, p.branch_id, p.variant_id, p.proposed_price, source, p.campaign_id, u.id],
    );
  }

  decide(u: AuthUser, id: string, decision: 'approved' | 'rejected', note: string | null) {
    return this.db.tx(u, async (c) => {
      const p = await one(
        c,
        `SELECT dp.*, (pb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date) AS days_left FROM discount_proposals dp JOIN product_batches pb ON pb.id = dp.batch_id WHERE dp.id = $1 FOR UPDATE OF dp`,
        [id],
      );
      if (!p) throw new NotFoundException();
      assertBranchAccess(u, p.branch_id);
      if (p.status !== 'proposed') throw new BadRequestException(`Already ${p.status}`);
      if (decision === 'approved') {
        if (p.days_left <= 0) throw new BadRequestException('Batch has expired');
        await this.applyApproval(c, u, p, 'manual');
      } else {
        await c.query(
          `UPDATE discount_proposals SET status = 'rejected', decided_by = $2, decided_at = now(), decision_note = $3 WHERE id = $1`,
          [id, u.id, note],
        );
      }
      if (note && decision === 'approved')
        await c.query(`UPDATE discount_proposals SET decision_note = $2 WHERE id = $1`, [id, note]);
      await this.audit.record(c, {
        companyId: u.companyId,
        branchId: p.branch_id,
        actorUserId: u.id,
        action: `discount.${decision}`,
        entityType: 'discount_proposal',
        entityId: id,
        after: { pct: Number(p.discount_pct), price: Number(p.proposed_price) },
        metadata: { note },
      });
      return { ok: true, status: decision };
    });
  }

  /** Ends an approved discount early: the batch goes back to its normal price. */
  endDiscount(u: AuthUser, id: string) {
    return this.db.tx(u, async (c) => {
      const p = await one(c, `SELECT * FROM discount_proposals WHERE id = $1 FOR UPDATE`, [id]);
      if (!p) throw new NotFoundException();
      assertBranchAccess(u, p.branch_id);
      if (p.status !== 'approved')
        throw new BadRequestException('Only an approved discount can be ended');
      await c.query(
        `UPDATE discount_proposals SET valid_to = now(), status = 'expired' WHERE id = $1`,
        [id],
      );
      await c.query(
        `UPDATE product_batches SET status = 'active' WHERE id = $1 AND status = 'discounted'`,
        [p.batch_id],
      );
      await c.query(`UPDATE campaign_items SET status = 'removed' WHERE proposal_id = $1`, [id]);
      await c.query(
        `INSERT INTO price_history (company_id, branch_id, variant_id, price, source, changed_by) VALUES ($1, $2, $3, $4, 'manual', $5)`,
        [p.company_id, p.branch_id, p.variant_id, p.current_price, u.id],
      );
      await this.audit.record(c, {
        companyId: u.companyId,
        branchId: p.branch_id,
        actorUserId: u.id,
        action: 'discount.ended',
        entityType: 'discount_proposal',
        entityId: id,
      });
      return { ok: true };
    });
  }
}

function validateConfig(cfg: FuzzyConfig) {
  if (!cfg?.inputs || !cfg.output || !Array.isArray(cfg.rules))
    throw new BadRequestException('Config needs inputs, output and rules');
  const [lo, hi] = cfg.discountRange ?? [];
  if (!(lo >= 0 && hi <= 90 && lo < hi))
    throw new BadRequestException('discountRange must be within 0..90 with min < max');
  for (const r of cfg.rules) {
    if (!(r.then in cfg.output))
      throw new BadRequestException(`Rule ${r.id}: unknown output ${r.then}`);
    for (const [input, cats] of Object.entries(r.if)) {
      const sets = (cfg.inputs as any)[input];
      if (!sets) throw new BadRequestException(`Rule ${r.id}: unknown input ${input}`);
      for (const cat of cats as string[])
        if (!(cat in sets))
          throw new BadRequestException(`Rule ${r.id}: unknown set ${input}.${cat}`);
    }
  }
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
