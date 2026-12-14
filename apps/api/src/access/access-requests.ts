import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/auth-user';
import { Db, one, rows } from '../common/db.service';
import { parse } from '../common/http';

const PERMISSIONS = ['journal.export'] as const;

/**
 * Permission requests: a user without a permission (for example printing the journal) asks for it, a company admin
 * (user.manage) approves or rejects, and can take an approved permission back later.
 * Approving adds a per-account grant (user_permissions); it applies on the user's next request.
 */
@Injectable()
export class AccessRequestsService {
  constructor(private readonly db: Db, private readonly audit: AuditService) {}

  list(u: AuthUser, q: { status?: string }) {
    const all = u.permissions.has('user.manage');
    return this.db.tx(u, (c) =>
      rows(
        c,
        `SELECT r.id, r.permission_code, r.note, r.status, r.created_at, r.decided_at, r.decision_note, r.branch_id,
                br.name AS branch_name, us.full_name AS user_name, us.account_code, dd.full_name AS decided_name, r.user_id
           FROM access_requests r JOIN users us ON us.id = r.user_id
           LEFT JOIN branches br ON br.id = r.branch_id LEFT JOIN users dd ON dd.id = r.decided_by
          WHERE r.company_id = $1 AND ($2::boolean OR r.user_id = $3) AND ($4::text IS NULL OR r.status = $4)
          ORDER BY (r.status = 'pending') DESC, r.created_at DESC LIMIT 300`,
        [u.companyId, all, u.id, q.status || null],
      ),
    );
  }

  create(u: AuthUser, b: { permission: (typeof PERMISSIONS)[number]; note?: string | null }) {
    if (u.permissions.has(b.permission)) throw new ConflictException('You already have this permission');
    return this.db.tx(u, async (c) => {
      const open = await one(c, `SELECT 1 FROM access_requests WHERE user_id = $1 AND permission_code = $2 AND status = 'pending'`, [u.id, b.permission]);
      if (open) throw new ConflictException('A request for this permission is already waiting');
      const r = await one(
        c,
        `INSERT INTO access_requests (company_id, branch_id, user_id, permission_code, note) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [u.companyId, u.branchId ?? null, u.id, b.permission, b.note?.trim() || null],
      );
      await this.audit.record(c, { companyId: u.companyId, branchId: u.branchId ?? null, actorUserId: u.id, action: 'access.requested', entityType: 'access_request', entityId: r.id, metadata: { permission: b.permission } });
      return { id: r.id };
    });
  }

  decide(u: AuthUser, id: string, b: { decision: 'approved' | 'rejected'; note?: string | null }) {
    return this.db.tx(u, async (c) => {
      const r = await one(c, `SELECT * FROM access_requests WHERE id = $1 FOR UPDATE`, [id]);
      if (!r) throw new NotFoundException();
      if (r.status !== 'pending') throw new ConflictException(`Request is already ${r.status}`);
      if (r.user_id === u.id) throw new BadRequestException('You cannot decide your own request');
      if (b.decision === 'approved') {
        await c.query(
          `INSERT INTO user_permissions (user_id, company_id, permission_id, branch_id, effect, granted_by)
           SELECT $1, $2, p.id, NULL, 'grant', $3 FROM permissions p WHERE p.code = $4
           ON CONFLICT (user_id, permission_id, branch_id) DO UPDATE SET effect = 'grant', granted_by = $3`,
          [r.user_id, r.company_id, u.id, r.permission_code],
        );
      }
      await c.query(`UPDATE access_requests SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4 WHERE id = $1`, [id, b.decision, u.id, b.note?.trim() || null]);
      await this.audit.record(c, { companyId: u.companyId, branchId: r.branch_id, actorUserId: u.id, action: `access.${b.decision}`, entityType: 'access_request', entityId: id, metadata: { permission: r.permission_code, userId: r.user_id } });
      return { ok: true };
    });
  }

  revoke(u: AuthUser, id: string) {
    return this.db.tx(u, async (c) => {
      const r = await one(c, `SELECT * FROM access_requests WHERE id = $1 FOR UPDATE`, [id]);
      if (!r) throw new NotFoundException();
      if (r.status !== 'approved') throw new ConflictException('Only an approved permission can be taken back');
      await c.query(
        `DELETE FROM user_permissions WHERE user_id = $1 AND permission_id = (SELECT id FROM permissions WHERE code = $2) AND effect = 'grant' AND branch_id IS NULL`,
        [r.user_id, r.permission_code],
      );
      await c.query(`UPDATE access_requests SET status = 'revoked', decided_by = $2, decided_at = now() WHERE id = $1`, [id, u.id]);
      await this.audit.record(c, { companyId: u.companyId, branchId: r.branch_id, actorUserId: u.id, action: 'access.revoked', entityType: 'access_request', entityId: id, metadata: { permission: r.permission_code, userId: r.user_id } });
      return { ok: true };
    });
  }
}

@Controller('access-requests')
export class AccessRequestsController {
  constructor(private readonly svc: AccessRequestsService) {}

  @Get()
  list(@CurrentUser() u: AuthUser, @Query() q: { status?: string }) {
    return this.svc.list(u, q);
  }

  @Post()
  @HttpCode(200)
  create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.create(u, parse(z.object({ permission: z.enum(PERMISSIONS), note: z.string().trim().max(500).nullish() }), body));
  }

  @Post(':id/decision')
  @HttpCode(200)
  @RequirePermissions('user.manage')
  decide(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.svc.decide(u, id, parse(z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(500).nullish() }), body));
  }

  @Post(':id/revoke')
  @HttpCode(200)
  @RequirePermissions('user.manage')
  revoke(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.revoke(u, id);
  }
}

@Module({ controllers: [AccessRequestsController], providers: [AccessRequestsService] })
export class AccessRequestsModule {}
