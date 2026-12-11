import { Injectable } from '@nestjs/common';
import { rows, type Tx } from '../common/db.service';
import { MailService } from './mail.service';

@Injectable()
export class NotifyService {
  constructor(private readonly mail: MailService) {}

  /** In-app notification to every active user of the company holding the permission. */
  async toPermission(c: Tx, companyId: string, permission: string, n: { kind: string; title: string; body?: string; link?: string }, branchId?: string | null): Promise<number> {
    const users = await rows<{ id: string }>(
      c,
      `SELECT DISTINCT u.id FROM users u
         JOIN role_permissions rp ON rp.role_id = u.role_id
         JOIN permissions p ON p.id = rp.permission_id AND p.code = $2
        WHERE u.company_id = $1 AND u.status IN ('active', 'pending') AND u.deleted_at IS NULL
          AND (u.branch_id IS NULL OR $3::uuid IS NULL OR u.branch_id = $3)`,
      [companyId, permission, branchId ?? null],
    );
    for (const u of users) {
      await c.query(
        `INSERT INTO notifications (company_id, user_id, kind, title, body, link) VALUES ($1, $2, $3, $4, $5, $6)`,
        [companyId, u.id, n.kind, n.title, n.body ?? null, n.link ?? null],
      );
    }
    return users.length;
  }

  async toUser(c: Tx, companyId: string, userId: string, n: { kind: string; title: string; body?: string; link?: string }): Promise<void> {
    await c.query(
      `INSERT INTO notifications (company_id, user_id, kind, title, body, link) VALUES ($1, $2, $3, $4, $5, $6)`,
      [companyId, userId, n.kind, n.title, n.body ?? null, n.link ?? null],
    );
  }

  /** Email to the headquarters addresses configured in Settings (never hard-coded). */
  async emailHq(c: Tx, companyId: string, subject: string, body: string): Promise<number> {
    const s = await rows<{ hq_alert_emails: string[] }>(c, 'SELECT hq_alert_emails FROM company_settings WHERE company_id = $1', [companyId]);
    const to = s[0]?.hq_alert_emails ?? [];
    for (const addr of to) await this.mail.send(c, companyId, addr, subject, body);
    return to.length;
  }
}
