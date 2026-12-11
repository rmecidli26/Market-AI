import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { AiModule } from '../ai/ai.controller';
import { AiService } from '../ai/ai.service';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/auth-user';
import { Db, one, rows } from '../common/db.service';
import { parse } from '../common/http';
import { NotifyService } from '../notify/notify.service';

const CreateSchema = z.object({
  groupId: z.string().uuid(),
  name: z.string().trim().min(2).max(120),
  startsAt: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  endsAt: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  branchIds: z.array(z.string().uuid()).optional(),
});

@Injectable()
export class CampaignsService {
  constructor(private readonly db: Db, private readonly ai: AiService, private readonly audit: AuditService, private readonly notify: NotifyService) {}

  list(u: AuthUser) {
    return this.db.tx(u, (c) =>
      rows(
        c,
        `SELECT dc.*, g.name AS group_name, g.code AS group_code, cu.full_name AS created_name, au.full_name AS approved_name,
                (SELECT count(*)::int FROM campaign_items ci WHERE ci.campaign_id = dc.id) AS items,
                (SELECT COALESCE(avg(dp.discount_pct), 0)::float FROM campaign_items ci JOIN discount_proposals dp ON dp.id = ci.proposal_id WHERE ci.campaign_id = dc.id) AS avg_pct,
                (SELECT COALESCE(sum(dp.expected_profit - dp.baseline_profit), 0)::bigint FROM campaign_items ci JOIN discount_proposals dp ON dp.id = ci.proposal_id WHERE ci.campaign_id = dc.id) AS expected_gain
           FROM discount_campaigns dc JOIN product_groups g ON g.id = dc.group_id
           LEFT JOIN users cu ON cu.id = dc.created_by LEFT JOIN users au ON au.id = dc.approved_by
          ORDER BY dc.created_at DESC LIMIT 200`,
      ),
    );
  }

  detail(u: AuthUser, id: string) {
    return this.db.tx(u, async (c) => {
      const camp = await one(c, `SELECT dc.*, g.name AS group_name FROM discount_campaigns dc JOIN product_groups g ON g.id = dc.group_id WHERE dc.id = $1`, [id]);
      if (!camp) throw new NotFoundException();
      const items = await rows(
        c,
        `SELECT ci.id, ci.status, ci.price, ci.ends_at, pb.id AS batch_id, pb.lot_number, pb.expires_on, pb.quantity_on_hand, br.name AS branch_name,
                v.full_name, v.sku, dp.id AS proposal_id, dp.current_price, dp.discount_pct::float, dp.confidence, dp.below_cost, dp.expected_units::float,
                dp.expected_profit, dp.baseline_profit, dp.explanation->'reasons' AS reasons,
                (pb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date) AS days_left,
                (SELECT COALESCE(sum(sh.quantity), 0)::int FROM sales_history sh WHERE sh.batch_id = pb.id AND sh.sold_on >= $2::date) AS sold_since_start
           FROM campaign_items ci JOIN product_batches pb ON pb.id = ci.batch_id JOIN branches br ON br.id = pb.branch_id
           JOIN product_variants v ON v.id = pb.variant_id JOIN discount_proposals dp ON dp.id = ci.proposal_id
          WHERE ci.campaign_id = $1 ORDER BY pb.expires_on`,
        [id, camp.starts_at],
      );
      return { ...camp, items };
    });
  }

  /** One campaign for a product group; each batch gets its own discount from the engine (never one flat rate). */
  create(u: AuthUser, body: z.infer<typeof CreateSchema>) {
    const startsAt = new Date(body.startsAt.length === 10 ? `${body.startsAt}T00:00:00+04:00` : body.startsAt);
    const endsAt = new Date(body.endsAt.length === 10 ? `${body.endsAt}T23:59:59+04:00` : body.endsAt);
    if (endsAt <= startsAt) throw new BadRequestException('End must be after start');
    return this.db.tx(u, async (c) => {
      const g = await one(c, `SELECT id, name FROM product_groups WHERE id = $1 AND deleted_at IS NULL`, [body.groupId]);
      if (!g) throw new NotFoundException('Group not found');
      const camp = await one(c, `INSERT INTO discount_campaigns (company_id, group_id, name, status, starts_at, ends_at, created_by) VALUES ($1, $2, $3, 'pending_approval', $4, $5, $6) RETURNING id`, [u.companyId, g.id, body.name, startsAt, endsAt, u.id]);
      const batches = await rows(
        c,
        `SELECT sb.id, sb.expires_on FROM sellable_batches sb JOIN product_variants v ON v.id = sb.variant_id JOIN products p ON p.id = v.product_id
          WHERE p.group_id = $1 AND ($2::uuid[] IS NULL OR sb.branch_id = ANY ($2))
            AND NOT EXISTS (SELECT 1 FROM discount_proposals dp WHERE dp.batch_id = sb.id AND dp.status = 'approved')`,
        [g.id, body.branchIds?.length ? body.branchIds : null],
      );
      const cfg = await this.ai.activeConfig(c, u.companyId!);
      let included = 0;
      let skipped = 0;
      for (const b of batches) {
        const a = await this.ai.analyse(c, u.companyId!, b.id, cfg);
        if (!a || a.discountPct === 0) {
          skipped++;
          continue;
        }
        const pid = await this.ai.store(c, u.companyId!, a, camp.id);
        const batchEnd = new Date(`${String(b.expires_on instanceof Date ? b.expires_on.toISOString().slice(0, 10) : b.expires_on)}T00:00:00+04:00`);
        await c.query(`INSERT INTO campaign_items (company_id, campaign_id, proposal_id, batch_id, price, ends_at) VALUES ($1, $2, $3, $4, $5, $6)`, [u.companyId, camp.id, pid, b.id, a.proposedPrice, batchEnd < endsAt ? batchEnd : endsAt]);
        included++;
      }
      await c.query(`INSERT INTO approval_requests (company_id, kind, subject_id, payload, requested_by) VALUES ($1, 'campaign', $2, $3, $4)`, [u.companyId, camp.id, JSON.stringify({ product: `${g.name}: ${body.name}`, campaignId: camp.id, items: included }), u.id]);
      await this.notify.toPermission(c, u.companyId!, 'campaign.approve', { kind: 'campaign_pending', title: `Kampaniya təsdiq gözləyir / Campaign awaits approval: ${body.name}`, link: `/campaigns` });
      await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: 'campaign.created', entityType: 'discount_campaign', entityId: camp.id, after: { group: g.name, included, skipped } });
      return { id: camp.id, included, skipped };
    });
  }

  decide(u: AuthUser, id: string, decision: 'approved' | 'rejected', note: string | null) {
    return this.db.tx(u, async (c) => {
      const camp = await one(c, `SELECT * FROM discount_campaigns WHERE id = $1 FOR UPDATE`, [id]);
      if (!camp) throw new NotFoundException();
      if (camp.status !== 'pending_approval') throw new BadRequestException(`Campaign is ${camp.status}`);
      if (camp.created_by === u.id) throw new ForbiddenException('You cannot approve your own campaign');
      const items = await rows(c, `SELECT ci.id AS item_id, dp.* FROM campaign_items ci JOIN discount_proposals dp ON dp.id = ci.proposal_id JOIN product_batches pb ON pb.id = ci.batch_id
                                    WHERE ci.campaign_id = $1 AND dp.status = 'proposed' AND pb.expires_on > (now() AT TIME ZONE 'Asia/Baku')::date`, [id]);
      if (decision === 'approved') {
        for (const it of items) await this.ai.applyApproval(c, u, it, 'campaign');
        await c.query(`UPDATE campaign_items SET status = 'active' WHERE campaign_id = $1 AND status = 'pending'`, [id]);
        await c.query(`UPDATE discount_campaigns SET status = 'active', approved_by = $2, approved_at = now() WHERE id = $1`, [id, u.id]);
      } else {
        await c.query(`UPDATE discount_proposals SET status = 'rejected', decided_by = $2, decided_at = now(), decision_note = $3 WHERE campaign_id = $1 AND status = 'proposed'`, [id, u.id, note]);
        await c.query(`UPDATE campaign_items SET status = 'removed' WHERE campaign_id = $1`, [id]);
        await c.query(`UPDATE discount_campaigns SET status = 'rejected', approved_by = $2, approved_at = now() WHERE id = $1`, [id, u.id]);
      }
      await c.query(`UPDATE approval_requests SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4 WHERE kind = 'campaign' AND subject_id = $1 AND status = 'pending'`, [id, decision, u.id, note]);
      if (camp.created_by) await this.notify.toUser(c, camp.company_id, camp.created_by, { kind: 'campaign_result', title: `${camp.name}: ${decision === 'approved' ? 'təsdiqləndi / approved' : 'rədd edildi / rejected'}`, link: '/campaigns' });
      await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: `campaign.${decision}`, entityType: 'discount_campaign', entityId: id, metadata: { items: items.length, note } });
      return { ok: true, status: decision };
    });
  }

  end(u: AuthUser, id: string) {
    return this.db.tx(u, async (c) => {
      const camp = await one(c, `SELECT * FROM discount_campaigns WHERE id = $1 FOR UPDATE`, [id]);
      if (!camp) throw new NotFoundException();
      if (camp.status !== 'active') throw new BadRequestException('Only an active campaign can be ended');
      const live = await rows(c, `SELECT dp.* FROM campaign_items ci JOIN discount_proposals dp ON dp.id = ci.proposal_id WHERE ci.campaign_id = $1 AND ci.status = 'active'`, [id]);
      for (const p of live) {
        await c.query(`UPDATE discount_proposals SET status = 'expired', valid_to = now() WHERE id = $1`, [p.id]);
        await c.query(`UPDATE product_batches SET status = 'active' WHERE id = $1 AND status = 'discounted'`, [p.batch_id]);
        await c.query(`INSERT INTO price_history (company_id, branch_id, variant_id, price, source, campaign_id, changed_by) VALUES ($1, $2, $3, $4, 'campaign', $5, $6)`, [p.company_id, p.branch_id, p.variant_id, p.current_price, id, u.id]);
      }
      await c.query(`UPDATE campaign_items SET status = 'ended' WHERE campaign_id = $1 AND status IN ('pending','active')`, [id]);
      await c.query(`UPDATE discount_campaigns SET status = 'ended', ends_at = LEAST(ends_at, now()) WHERE id = $1`, [id]);
      await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: 'campaign.ended', entityType: 'discount_campaign', entityId: id });
      return { ok: true };
    });
  }
}

const Decision = z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().max(500).optional().nullable() });

@Controller('campaigns')
export class CampaignsController {
  constructor(private readonly svc: CampaignsService) {}

  @Get()
  @RequirePermissions('campaign.view')
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u);
  }

  @Get(':id')
  @RequirePermissions('campaign.view')
  detail(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.detail(u, id);
  }

  @Post()
  @RequirePermissions('campaign.manage')
  create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.create(u, parse(CreateSchema, body));
  }

  @Post(':id/decision')
  @HttpCode(200)
  @RequirePermissions('campaign.approve')
  decide(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(Decision, body);
    return this.svc.decide(u, id, b.decision, b.note ?? null);
  }

  @Post(':id/end')
  @HttpCode(200)
  @RequirePermissions('campaign.manage')
  end(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.end(u, id);
  }
}

@Module({ imports: [AiModule], controllers: [CampaignsController], providers: [CampaignsService] })
export class CampaignsModule {}
