import { BadRequestException, Body, Controller, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/auth-user';
import { Db, one, rows } from '../common/db.service';
import { parse } from '../common/http';

@Injectable()
export class SecurityService {
  constructor(private readonly db: Db, private readonly audit: AuditService) {}

  overview(u: AuthUser) {
    const branch = u.scope === 'branch' ? u.branchId : null;
    return this.db.tx(u, async (c) => {
      const counts = await one(
        c,
        `SELECT (SELECT count(*)::int FROM security_alerts WHERE state = 'open' AND ($1::uuid IS NULL OR branch_id = $1)) AS open_alerts,
                (SELECT count(*)::int FROM security_alerts WHERE state = 'open' AND severity IN ('high','critical') AND ($1::uuid IS NULL OR branch_id = $1)) AS high_alerts,
                (SELECT count(*)::int FROM approval_requests WHERE status = 'pending' AND kind = 'stock_removal' AND ($1::uuid IS NULL OR branch_id = $1)) AS held_removals,
                (SELECT count(*)::int FROM login_events WHERE event IN ('password_fail','otp_fail','locked','otp_rate_limited') AND created_at > now() - interval '24 hours') AS failed_logins_24h,
                (SELECT count(*)::int FROM users WHERE status = 'locked' OR locked_until > now()) AS locked_users,
                (SELECT COALESCE(sum(-sm.quantity * pb.purchase_price), 0)::bigint FROM stock_movements sm JOIN product_batches pb ON pb.id = sm.batch_id
                  WHERE sm.movement_type IN ('removal','write_off') AND sm.created_at > now() - interval '30 days' AND ($1::uuid IS NULL OR sm.branch_id = $1)) AS removed_value_30d`,
        [branch],
      );
      const byBranch = await rows(
        c,
        `SELECT br.name, count(sa.*)::int AS alerts FROM branches br LEFT JOIN security_alerts sa ON sa.branch_id = br.id AND sa.created_at > now() - interval '30 days'
          WHERE br.deleted_at IS NULL AND ($1::uuid IS NULL OR br.id = $1) GROUP BY br.name ORDER BY alerts DESC`,
        [branch],
      );
      const topUsers = await rows(
        c,
        `SELECT us.full_name, us.account_code, count(*)::int AS removals, COALESCE(sum(-sm.quantity), 0)::int AS units
           FROM stock_movements sm JOIN users us ON us.id = sm.actor_user_id
          WHERE sm.movement_type IN ('removal','write_off') AND sm.created_at > now() - interval '30 days' AND ($1::uuid IS NULL OR sm.branch_id = $1)
          GROUP BY us.full_name, us.account_code ORDER BY units DESC LIMIT 8`,
        [branch],
      );
      return { ...counts, byBranch, topUsers };
    });
  }

  alerts(u: AuthUser, q: { state?: string; severity?: string }) {
    return this.db.tx(u, (c) =>
      rows(
        c,
        `SELECT sa.*, br.name AS branch_name, us.full_name AS user_name, us.account_code, ar.status AS approval_status
           FROM security_alerts sa LEFT JOIN branches br ON br.id = sa.branch_id LEFT JOIN users us ON us.id = sa.user_id LEFT JOIN approval_requests ar ON ar.id = sa.approval_id
          WHERE ($1::text IS NULL OR sa.state = $1) AND ($2::text IS NULL OR sa.severity = $2) AND ($3::uuid IS NULL OR sa.branch_id = $3)
          ORDER BY (sa.state = 'open') DESC, sa.created_at DESC LIMIT 300`,
        [q.state || null, q.severity || null, u.scope === 'branch' ? u.branchId : null],
      ),
    );
  }

  setAlert(u: AuthUser, id: string, state: 'acknowledged' | 'closed', note: string | null) {
    return this.db.tx(u, async (c) => {
      const a = await one(c, `UPDATE security_alerts SET state = $2 WHERE id = $1 AND ($3::uuid IS NULL OR branch_id = $3) RETURNING id, branch_id`, [id, state, u.scope === 'branch' ? u.branchId : null]);
      if (!a) throw new NotFoundException();
      await this.audit.record(c, { companyId: u.companyId, branchId: a.branch_id, actorUserId: u.id, action: `security.alert_${state}`, entityType: 'security_alert', entityId: id, metadata: { note } });
      return { ok: true };
    });
  }

  auditLog(u: AuthUser, q: { action?: string; actor?: string; entityType?: string; from?: string; to?: string; limit?: string }) {
    return this.db.tx(u, (c) =>
      rows(
        c,
        `SELECT a.id, a.action, a.entity_type, a.entity_id, a.before, a.after, a.metadata, a.ip::text, a.created_at, encode(a.hash, 'hex') AS hash,
                us.full_name AS actor_name, us.account_code AS actor_code, br.name AS branch_name
           FROM audit_logs a LEFT JOIN users us ON us.id = a.actor_user_id LEFT JOIN branches br ON br.id = a.branch_id
          WHERE a.company_id = $1 AND ($2::text IS NULL OR a.action ILIKE $2 || '%') AND ($3::text IS NULL OR us.full_name ILIKE '%' || $3 || '%' OR us.account_code = $3)
            AND ($4::text IS NULL OR a.entity_type = $4) AND ($5::date IS NULL OR a.created_at >= $5) AND ($6::date IS NULL OR a.created_at < $6::date + 1)
          ORDER BY a.id DESC LIMIT $7`,
        [u.companyId, q.action || null, q.actor || null, q.entityType || null, q.from || null, q.to || null, Math.min(1000, Number(q.limit) || 300)],
      ),
    );
  }

  /** Recomputes the hash chain; reports the first broken record if anyone altered history at database level. */
  verify(u: AuthUser) {
    return this.db.tx(u, async (c) => {
      const r = await one(c, `SELECT app.verify_audit_chain($1) AS broken, (SELECT count(*)::int FROM audit_logs WHERE company_id = $1) AS records`, [u.companyId]);
      return { ok: r.broken === null, records: r.records, brokenAt: r.broken === null ? null : Number(r.broken) };
    });
  }

  logins(u: AuthUser, q: { event?: string }) {
    return this.db.tx(u, (c) =>
      rows(
        c,
        `SELECT le.id, le.event, le.identifier, le.ip::text, le.user_agent, le.created_at, us.full_name, us.account_code
           FROM login_events le LEFT JOIN users us ON us.id = le.user_id
          WHERE ($1::text IS NULL OR le.event = $1) ORDER BY le.created_at DESC LIMIT 300`,
        [q.event || null],
      ),
    );
  }

  sessions(u: AuthUser) {
    return this.db.platform((c) =>
      rows(
        c,
        `SELECT s.id, s.state, s.ip::text, s.user_agent, s.created_at, s.last_seen_at, s.expires_at, us.full_name, us.account_code
           FROM user_sessions s JOIN users us ON us.id = s.user_id
          WHERE us.company_id = $1 AND s.state = 'active' AND s.expires_at > now() ORDER BY s.last_seen_at DESC LIMIT 200`,
        [u.companyId],
      ),
    );
  }

  revokeSession(u: AuthUser, id: string) {
    return this.db.platform(async (c) => {
      const s = await one(c, `UPDATE user_sessions s SET state = 'revoked', revoked_at = now(), revoke_reason = 'admin' FROM users us
                               WHERE s.id = $1 AND us.id = s.user_id AND us.company_id = $2 AND s.state = 'active' RETURNING s.user_id`, [id, u.companyId]);
      if (!s) throw new BadRequestException('Session not active');
      await this.audit.record(c, { companyId: u.companyId, actorUserId: u.id, action: 'security.session_revoked', entityType: 'user_session', entityId: id, metadata: { user: s.user_id } });
      return { ok: true };
    });
  }
}

@Controller('security')
export class SecurityController {
  constructor(private readonly svc: SecurityService) {}

  @Get('overview')
  @RequirePermissions('security.view')
  overview(@CurrentUser() u: AuthUser) {
    return this.svc.overview(u);
  }

  @Get('alerts')
  @RequirePermissions('security.view')
  alerts(@CurrentUser() u: AuthUser, @Query() q: { state?: string; severity?: string }) {
    return this.svc.alerts(u, q);
  }

  @Post('alerts/:id')
  @HttpCode(200)
  @RequirePermissions('security.view', 'inventory.approve_removal')
  setAlert(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const b = parse(z.object({ state: z.enum(['acknowledged', 'closed']), note: z.string().max(500).optional().nullable() }), body);
    return this.svc.setAlert(u, id, b.state, b.note ?? null);
  }

  @Get('audit')
  @RequirePermissions('audit.view')
  audit(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) {
    return this.svc.auditLog(u, q);
  }

  @Get('audit/verify')
  @RequirePermissions('audit.view')
  verify(@CurrentUser() u: AuthUser) {
    return this.svc.verify(u);
  }

  @Get('logins')
  @RequirePermissions('audit.view')
  logins(@CurrentUser() u: AuthUser, @Query() q: { event?: string }) {
    return this.svc.logins(u, q);
  }

  @Get('sessions')
  @RequirePermissions('user.manage')
  sessions(@CurrentUser() u: AuthUser) {
    return this.svc.sessions(u);
  }

  @Post('sessions/:id/revoke')
  @HttpCode(200)
  @RequirePermissions('user.manage')
  revoke(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.revokeSession(u, id);
  }
}

@Module({ controllers: [SecurityController], providers: [SecurityService] })
export class SecurityModule {}
