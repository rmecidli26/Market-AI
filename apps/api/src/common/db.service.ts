import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../database/database.module';
import { withTenant } from '../database/tenant';
import type { AuthUser } from './auth-user';

export type Tx = PoolClient;

@Injectable()
export class Db {
  constructor(@Inject(PG_POOL) readonly pool: Pool) {}

  /** Runs fn in a transaction scoped to the user's company (row-level security applies). */
  tx<T>(user: AuthUser, fn: (c: Tx) => Promise<T>): Promise<T> {
    if (!user.companyId) {
      if (user.scope === 'platform') return withTenant(this.pool, { platformAdmin: true, userId: user.id }, fn);
      throw new ForbiddenException('No company');
    }
    return withTenant(this.pool, { companyId: user.companyId, userId: user.id, hideBoycott: user.readOnly }, fn);
  }

  /** Platform context: only for auth, background jobs and the public customer endpoints. */
  platform<T>(fn: (c: Tx) => Promise<T>): Promise<T> {
    return withTenant(this.pool, { platformAdmin: true }, fn);
  }

  company<T>(companyId: string, fn: (c: Tx) => Promise<T>): Promise<T> {
    return withTenant(this.pool, { companyId }, fn);
  }
}

/** Branch the user may act on. Branch roles are pinned to their own branch whatever they ask for. */
export function scopedBranch(user: AuthUser, requested?: string | null): string | null {
  if (user.scope === 'branch') {
    if (requested && requested !== user.branchId) throw new ForbiddenException('Not your branch');
    return user.branchId;
  }
  return requested ?? null;
}

export function assertBranchAccess(user: AuthUser, branchId: string): void {
  if (user.scope === 'branch' && user.branchId !== branchId) throw new ForbiddenException('Not your branch');
}

export async function rows<T = any>(c: Tx, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await c.query(sql, params)).rows as T[];
}

export async function one<T = any>(c: Tx, sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await c.query(sql, params)).rows[0] as T | undefined;
}
