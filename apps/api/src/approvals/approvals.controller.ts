import { BadRequestException, Body, Controller, HttpCode, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, type AuthUser } from '../common/auth-user';
import { assertBranchAccess, Db, one, rows, scopedBranch } from '../common/db.service';
import { parse } from '../common/http';
import { InventoryModule } from '../inventory/inventory.module';
import { InventoryService } from '../inventory/inventory.service';
import { NotifyService } from '../notify/notify.service';

const PERMISSION_FOR: Record<string, string> = {
  stock_removal: 'inventory.approve_removal',
  transfer: 'transfer.approve',
  discount: 'discount.approve',
  campaign: 'campaign.approve',
  below_cost_price: 'price.approve_below_cost',
};

@Injectable()
export class ApprovalsService {
  constructor(private readonly db: Db, private readonly inventory: InventoryService, private readonly audit: AuditService, private readonly notify: NotifyService) {}

  list(u: AuthUser, q: { status?: string; kind?: string }) {
    const branch = scopedBranch(u, null);
    return this.db.tx(u, (c) =>
      rows(
        c,
        `SELECT a.*, r.account_code AS requested_code, r.full_name AS requested_name, d.full_name AS decided_name, br.name AS branch_name
           FROM approval_requests a LEFT JOIN users r ON r.id = a.requested_by LEFT JOIN users d ON d.id = a.decided_by
           LEFT JOIN branches br ON br.id = a.branch_id
          WHERE ($1::text IS NULL OR a.status = $1) AND ($2::text IS NULL OR a.kind = $2) AND ($3::uuid IS NULL OR a.branch_id = $3)
          ORDER BY (a.status = 'pending') DESC, a.created_at DESC LIMIT 300`,
        [q.status || null, q.kind || null, branch],
      ),
    );
  }

  decide(u: AuthUser, id: string, decision: 'approved' | 'rejected', note: string | null) {
    return this.db.tx(u, async (c) => {
      const a = await one(c, `SELECT * FROM approval_requests WHERE id = $1 FOR UPDATE`, [id]);
      if (!a) throw new NotFoundException();
      if (a.status !== 'pending') throw new BadRequestException(`Already ${a.status}`);
      if (a.kind === 'transfer' || a.kind === 'campaign') throw new BadRequestException({ message: `Decide this ${a.kind} on its own page`, link: a.kind === 'transfer' ? '/transfers' : '/campaigns' });
      const perm = PERMISSION_FOR[a.kind];
      if (!u.permissions.has(perm)) throw new ForbiddenException({ message: 'Missing permission', missing: [perm] });
      if (a.requested_by === u.id) throw new ForbiddenException('You cannot approve your own request');
      if (a.branch_id) assertBranchAccess(u, a.branch_id);
      if (decision === 'approved' && a.kind === 'stock_removal') await this.inventory.applyHeld(c, u, a);
      await c.query(`UPDATE approval_requests SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4 WHERE id = $1`, [id, decision, u.id, note]);
      await c.query(`UPDATE security_alerts SET state = 'closed' WHERE approval_id = $1`, [id]);
      if (a.requested_by) {
        await this.notify.toUser(c, a.company_id, a.requested_by, {
          kind: 'approval_result',
          title: decision === 'approved' ? 'Sorğunuz təsdiqləndi / Your request was approved' : 'Sorğunuz rədd edildi / Your request was rejected',
          body: `${a.payload.product ?? a.kind}${note ? ` · ${note}` : ''}`,
          link: '/approvals',
        });
      }
      await this.audit.record(c, { companyId: a.company_id, branchId: a.branch_id, actorUserId: u.id, action: `approval.${decision}`, entityType: 'approval_request', entityId: id, metadata: { kind: a.kind, note } });
      return { ok: true, status: decision };
    });
  }
}

@Controller('approvals')
export class ApprovalsController {
  constructor(private readonly svc: ApprovalsService) {}

  @Get()
  list(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) {
    return this.svc.list(u, q);
  }

  @Post(':id/decision')
  @HttpCode(200)
  decide(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(500).nullish() }), body);
    return this.svc.decide(u, id, b.decision, b.note ?? null);
  }
}

@Module({ imports: [InventoryModule], controllers: [ApprovalsController], providers: [ApprovalsService] })
export class ApprovalsModule {}
