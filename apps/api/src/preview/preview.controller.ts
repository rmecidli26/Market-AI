import { Controller, Get, Inject, NotFoundException } from '@nestjs/common';
import type { Pool } from 'pg';
import { Public } from '../common/auth-user';
import { PG_POOL } from '../database/database.module';
import { withTenant } from '../database/tenant';

export interface PreviewOverview {
  notice: string;
  generatedAt: string;
  company: {
    id: string;
    code: string;
    name: string;
    currency: string;
    locale: string;
    timezone: string;
    isDemo: true;
  };
  branches: {
    id: string;
    code: string;
    name: string;
    city: string | null;
    latitude: number | null;
    longitude: number | null;
    status: string;
    isPublic: boolean;
    users: number;
  }[];
  users: {
    accountCode: string;
    fullName: string;
    email: string;
    role: string;
    roleName: string;
    branch: string | null;
    status: string;
    createdAt: string;
  }[];
  roles: { code: string; name: string; scope: string; permissions: number }[];
  permissionsTotal: number;
  auditRecords: number;
  migrations: number;
}

/**
 * Read-only preview of the DEMO company, so the console can be looked at before login exists (Phase 3).
 * Only registered when PREVIEW_API_ENABLED=true outside production, and only ever returns a company
 * with is_demo = true. It never exposes real tenants.
 */
@Public()
@Controller('preview')
export class PreviewController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  @Get('overview')
  async overview(): Promise<PreviewOverview> {
    const company = await withTenant(
      this.pool,
      { platformAdmin: true },
      async (c) =>
        (
          await c.query(
            `SELECT id, code, name, default_currency, default_locale, timezone FROM companies
          WHERE is_demo AND deleted_at IS NULL ORDER BY created_at LIMIT 1`,
          )
        ).rows[0],
    );
    if (!company) throw new NotFoundException('No demo company. Run: pnpm db:seed:demo');

    return withTenant(this.pool, { companyId: company.id }, async (c) => {
      const branches = await c.query(
        `SELECT b.id, b.code, b.name, b.city, b.latitude::float8 AS latitude, b.longitude::float8 AS longitude,
                b.status, b.is_public, count(u.id)::int AS users
           FROM branches b LEFT JOIN users u ON u.branch_id = b.id AND u.deleted_at IS NULL
          WHERE b.deleted_at IS NULL GROUP BY b.id ORDER BY b.code`,
      );
      const users = await c.query(
        `SELECT u.account_code, u.full_name, u.email, r.code AS role, r.name AS role_name, b.name AS branch,
                u.status, u.created_at
           FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN branches b ON b.id = u.branch_id
          WHERE u.deleted_at IS NULL ORDER BY u.account_code`,
      );
      const roles = await c.query(
        `SELECT r.code, r.name, r.scope, count(rp.permission_id)::int AS permissions
           FROM roles r LEFT JOIN role_permissions rp ON rp.role_id = r.id
          WHERE r.scope <> 'platform' GROUP BY r.id
          ORDER BY CASE r.scope WHEN 'company' THEN 0 ELSE 1 END, permissions DESC`,
      );
      const counts = await c.query(
        `SELECT (SELECT count(*) FROM permissions)::int AS permissions,
                (SELECT count(*) FROM audit_logs)::int AS audit,
                (SELECT count(*) FROM schema_migrations)::int AS migrations`,
      );
      const n = counts.rows[0];
      return {
        notice: 'DEMO data for preview only. Login and permissions arrive in Phase 3.',
        generatedAt: new Date().toISOString(),
        company: {
          id: company.id,
          code: company.code,
          name: company.name,
          currency: company.default_currency,
          locale: company.default_locale,
          timezone: company.timezone,
          isDemo: true,
        },
        branches: branches.rows.map((b) => ({
          id: b.id,
          code: b.code,
          name: b.name,
          city: b.city,
          latitude: b.latitude,
          longitude: b.longitude,
          status: b.status,
          isPublic: b.is_public,
          users: b.users,
        })),
        users: users.rows.map((u) => ({
          accountCode: u.account_code,
          fullName: u.full_name,
          email: u.email,
          role: u.role,
          roleName: u.role_name,
          branch: u.branch,
          status: u.status,
          createdAt: new Date(u.created_at).toISOString(),
        })),
        roles: roles.rows.map((r) => ({
          code: r.code,
          name: r.name,
          scope: r.scope,
          permissions: r.permissions,
        })),
        permissionsTotal: n.permissions,
        auditRecords: n.audit,
        migrations: n.migrations,
      };
    });
  }
}
