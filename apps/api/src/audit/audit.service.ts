import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';

export interface AuditEntry {
  companyId: string | null;
  branchId?: string | null;
  actorUserId?: string | null;
  /** module.verb, e.g. 'user.created' or 'stock.removal_held' */
  action: string;
  entityType: string;
  entityId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  before?: unknown;
  after?: unknown;
  metadata?: Record<string, unknown>;
}

/**
 * Writes audit records. Always call with the same client (transaction) as the change
 * being audited, so the change and its audit record commit or roll back together.
 */
@Injectable()
export class AuditService {
  async record(client: PoolClient, e: AuditEntry): Promise<{ id: string }> {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO audit_logs
         (company_id, branch_id, actor_user_id, action, entity_type, entity_id, ip, user_agent, before, after, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        e.companyId,
        e.branchId ?? null,
        e.actorUserId ?? null,
        e.action,
        e.entityType,
        e.entityId ?? null,
        e.ip ?? null,
        e.userAgent ?? null,
        e.before === undefined ? null : JSON.stringify(e.before),
        e.after === undefined ? null : JSON.stringify(e.after),
        JSON.stringify(e.metadata ?? {}),
      ],
    );
    return rows[0]!;
  }
}
