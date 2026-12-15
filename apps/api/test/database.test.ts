import { PERMISSIONS, SYSTEM_ROLES } from '@market-ai/schemas';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCEPTED_EARLIER_CHECKSUMS, runMigrations } from '../src/database/migrator';
import { seedDemo } from '../src/database/seed-demo';
import { withTenant } from '../src/database/tenant';
import { AuditService } from '../src/audit/audit.service';
import { createTestDb, type TestDb } from './helpers/test-db';

let db: TestDb;
let companyA: string;
let companyB: string;
let branchA: string;
let branchB: string;

const platform = { platformAdmin: true } as const;

beforeAll(async () => {
  db = await createTestDb();
  await withTenant(db.pool, platform, async (c) => {
    const a = await c.query<{ id: string }>(
      `INSERT INTO companies (code, name) VALUES ('TEST_A', 'Test A') RETURNING id`,
    );
    const b = await c.query<{ id: string }>(
      `INSERT INTO companies (code, name) VALUES ('TEST_B', 'Test B') RETURNING id`,
    );
    companyA = a.rows[0]!.id;
    companyB = b.rows[0]!.id;
    const ba = await c.query<{ id: string }>(
      `INSERT INTO branches (company_id, code, name) VALUES ($1, 'A1', 'A branch') RETURNING id`,
      [companyA],
    );
    const bb = await c.query<{ id: string }>(
      `INSERT INTO branches (company_id, code, name) VALUES ($1, 'B1', 'B branch') RETURNING id`,
      [companyB],
    );
    branchA = ba.rows[0]!.id;
    branchB = bb.rows[0]!.id;
  });
});

afterAll(async () => {
  await db?.drop();
});

const roleId = (code: string) =>
  withTenant(
    db.pool,
    platform,
    async (c) =>
      (
        await c.query<{ id: string }>(
          'SELECT id FROM roles WHERE code = $1 AND company_id IS NULL',
          [code],
        )
      ).rows[0]!.id,
  );

describe('migrations', () => {
  it('are idempotent: a second run applies nothing', async () => {
    const r = await runMigrations(db.pool);
    expect(r.applied).toEqual([]);
    expect(r.skipped.length).toBeGreaterThanOrEqual(11);
  });

  it('accept the earlier text of 0023 (already applied in production) and move the record forward', async () => {
    const file = '0023_journal_access.sql';
    const [earlier] = ACCEPTED_EARLIER_CHECKSUMS[file]!;
    const now = (await db.pool.query<{ checksum: string }>('SELECT checksum FROM schema_migrations WHERE version = $1', [file])).rows[0]!.checksum;
    expect(now).not.toBe(earlier);
    await db.pool.query('UPDATE schema_migrations SET checksum = $2 WHERE version = $1', [file, earlier]);
    const r = await runMigrations(db.pool);
    expect(r.applied).toEqual([]);
    const after = (await db.pool.query<{ checksum: string }>('SELECT checksum FROM schema_migrations WHERE version = $1', [file])).rows[0]!.checksum;
    expect(after).toBe(now);
  });

  it('still reject any other changed migration', async () => {
    const file = '0022_markup_settings.sql';
    const keep = (await db.pool.query<{ checksum: string }>('SELECT checksum FROM schema_migrations WHERE version = $1', [file])).rows[0]!.checksum;
    await db.pool.query('UPDATE schema_migrations SET checksum = $2 WHERE version = $1', [file, 'deadbeef']);
    await expect(runMigrations(db.pool)).rejects.toThrow(/was changed after it was applied/);
    await db.pool.query('UPDATE schema_migrations SET checksum = $2 WHERE version = $1', [file, keep]);
  });

  it('seed exactly the permission catalogue in packages/schemas', async () => {
    const codes = await withTenant(db.pool, platform, async (c) =>
      (await c.query<{ code: string }>('SELECT code FROM permissions ORDER BY code')).rows.map(
        (r) => r.code,
      ),
    );
    expect(codes).toEqual([...PERMISSIONS].sort());
  });

  it('seed the four system roles', async () => {
    const codes = await withTenant(db.pool, { companyId: companyA }, async (c) =>
      (
        await c.query<{ code: string }>('SELECT code FROM roles WHERE is_system ORDER BY code')
      ).rows.map((r) => r.code),
    );
    expect(codes).toEqual([...SYSTEM_ROLES].sort());
  });

  it('give branch employees no approval permissions', async () => {
    const codes = await withTenant(db.pool, platform, async (c) =>
      (
        await c.query<{ code: string }>(
          `SELECT p.code FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
          WHERE r.code = 'branch_employee'`,
        )
      ).rows.map((r) => r.code),
    );
    expect(codes.some((c) => c.includes('approve'))).toBe(false);
  });
});

describe('tenant isolation (row-level security)', () => {
  it('shows a company only its own branches', async () => {
    const ids = await withTenant(db.pool, { companyId: companyA }, async (c) =>
      (await c.query<{ id: string }>('SELECT id FROM branches')).rows.map((r) => r.id),
    );
    expect(ids).toEqual([branchA]);
  });

  it('shows no tenant rows when no context is set', async () => {
    const { rows } = await db.pool.query('SELECT id FROM branches');
    expect(rows).toEqual([]);
  });

  it('rejects inserting a branch into another company', async () => {
    await expect(
      withTenant(db.pool, { companyId: companyA }, (c) =>
        c.query(`INSERT INTO branches (company_id, code, name) VALUES ($1, 'X1', 'Intruder')`, [
          companyB,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('rejects moving a branch to another company', async () => {
    const updated = await withTenant(
      db.pool,
      { companyId: companyA },
      async (c) =>
        (await c.query(`UPDATE branches SET name = 'renamed' WHERE id = $1`, [branchB])).rowCount,
    );
    expect(updated).toBe(0);
  });

  it('does not let a tenant create companies', async () => {
    await expect(
      withTenant(db.pool, { companyId: companyA }, (c) =>
        c.query(`INSERT INTO companies (code, name) VALUES ('ROGUE', 'Rogue')`),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('refuses a context without company unless platform admin', async () => {
    await expect(withTenant(db.pool, {}, async () => 1)).rejects.toThrow(/companyId/);
  });
});

describe('users', () => {
  it('get a unique account code', async () => {
    const managerRole = await roleId('branch_manager');
    const code = await withTenant(
      db.pool,
      { companyId: companyA },
      async (c) =>
        (
          await c.query<{ account_code: string }>(
            `INSERT INTO users (company_id, branch_id, role_id, full_name, email)
         VALUES ($1, $2, $3, 'Aysel Məmmədova', 'aysel@example.test') RETURNING account_code`,
            [companyA, branchA, managerRole],
          )
        ).rows[0]!.account_code,
    );
    expect(code).toMatch(/^MA-\d{6}$/);
  });

  it('cannot be assigned to a branch of another company', async () => {
    const managerRole = await roleId('branch_manager');
    await expect(
      withTenant(db.pool, platform, (c) =>
        c.query(
          `INSERT INTO users (company_id, branch_id, role_id, full_name, email) VALUES ($1, $2, $3, 'X', 'x@example.test')`,
          [companyA, branchB, managerRole],
        ),
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it('must match the role scope (branch role needs a branch)', async () => {
    const employeeRole = await roleId('branch_employee');
    await expect(
      withTenant(db.pool, { companyId: companyA }, (c) =>
        c.query(
          `INSERT INTO users (company_id, role_id, full_name, email) VALUES ($1, $2, 'Y', 'y@example.test')`,
          [companyA, employeeRole],
        ),
      ),
    ).rejects.toThrow(/branch role needs a branch/);
  });

  it('cannot hold the platform role inside a company', async () => {
    const superRole = await roleId('super_admin');
    await expect(
      withTenant(db.pool, { companyId: companyA }, (c) =>
        c.query(
          `INSERT INTO users (company_id, role_id, full_name, email) VALUES ($1, $2, 'Z', 'z@example.test')`,
          [companyA, superRole],
        ),
      ),
    ).rejects.toThrow(/platform role/);
  });

  it('treat email as case-insensitive and unique', async () => {
    const adminRole = await roleId('company_admin');
    await expect(
      withTenant(db.pool, { companyId: companyA }, (c) =>
        c.query(
          `INSERT INTO users (company_id, role_id, full_name, email) VALUES ($1, $2, 'Dup', 'AYSEL@example.test')`,
          [companyA, adminRole],
        ),
      ),
    ).rejects.toThrow(/duplicate key/);
  });
});

describe('audit log', () => {
  const audit = new AuditService();

  it('chains each record to the previous one and verifies', async () => {
    await withTenant(db.pool, { companyId: companyA }, async (c) => {
      await audit.record(c, {
        companyId: companyA,
        action: 'branch.updated',
        entityType: 'branch',
        entityId: branchA,
        after: { name: 'A' },
      });
      await audit.record(c, {
        companyId: companyA,
        action: 'branch.updated',
        entityType: 'branch',
        entityId: branchA,
        after: { name: 'B' },
      });
    });
    const result = await withTenant(db.pool, { companyId: companyA }, async (c) => {
      const rows = (
        await c.query<{ prev_hash: Buffer | null; hash: Buffer }>(
          'SELECT prev_hash, hash FROM audit_logs ORDER BY id',
        )
      ).rows;
      const broken = (
        await c.query<{ b: string | null }>('SELECT app.verify_audit_chain($1) AS b', [companyA])
      ).rows[0]!.b;
      return { rows, broken };
    });
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]!.prev_hash).toBeNull();
    expect(result.rows[1]!.prev_hash!.equals(result.rows[0]!.hash)).toBe(true);
    expect(result.broken).toBeNull();
  });

  it('allows no UPDATE or DELETE through row-level security', async () => {
    const counts = await withTenant(db.pool, { companyId: companyA }, async (c) => [
      (await c.query(`UPDATE audit_logs SET action = 'x.y'`)).rowCount,
      (await c.query('DELETE FROM audit_logs')).rowCount,
    ]);
    expect(counts).toEqual([0, 0]);
  });

  it('rejects UPDATE, DELETE and TRUNCATE by trigger even with row-level security lifted', async () => {
    for (const sql of [
      `UPDATE audit_logs SET action = 'x.y'`,
      'DELETE FROM audit_logs',
      'TRUNCATE audit_logs',
    ]) {
      await expect(
        withTenant(db.pool, platform, async (c) => {
          // Simulates an owner bypassing RLS; the transaction is rolled back either way.
          await c.query('ALTER TABLE audit_logs NO FORCE ROW LEVEL SECURITY');
          await c.query(sql);
        }),
      ).rejects.toThrow(/append-only/);
    }
  });

  it("hides other companies' audit records and rejects writing them", async () => {
    const seen = await withTenant(
      db.pool,
      { companyId: companyB },
      async (c) => (await c.query('SELECT id FROM audit_logs')).rowCount,
    );
    expect(seen).toBe(0);
    await expect(
      withTenant(db.pool, { companyId: companyB }, (c) =>
        audit.record(c, { companyId: companyA, action: 'user.created', entityType: 'user' }),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('rolls back with the change it describes', async () => {
    await expect(
      withTenant(db.pool, { companyId: companyA }, async (c) => {
        await audit.record(c, {
          companyId: companyA,
          action: 'branch.deleted',
          entityType: 'branch',
        });
        throw new Error('change failed');
      }),
    ).rejects.toThrow('change failed');
    const n = await withTenant(
      db.pool,
      { companyId: companyA },
      async (c) =>
        (await c.query(`SELECT 1 FROM audit_logs WHERE action = 'branch.deleted'`)).rowCount,
    );
    expect(n).toBe(0);
  });
});

describe('demo seed', () => {
  it('is labelled as demo and idempotent', async () => {
    await seedDemo(db.pool);
    const r = await seedDemo(db.pool);
    const rows = await withTenant(
      db.pool,
      { companyId: r.companyId },
      async (c) =>
        (
          await c.query<{ name: string; company_code: string; is_demo: boolean }>(
            'SELECT b.name, co.code AS company_code, co.is_demo FROM branches b JOIN companies co ON co.id = b.company_id',
          )
        ).rows,
    );
    expect(rows).toHaveLength(3);
    // The demo data is labelled at company level (is_demo + code DEMO); the visible names stay realistic on purpose.
    expect(rows.every((x) => x.is_demo && x.company_code === 'DEMO')).toBe(true);
  });
});
