import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { loadDotEnv } from '../../src/config/dotenv';
import { runMigrations } from '../../src/database/migrator';

const APP_ROLE = 'market_ai_test_app';

export interface TestDb {
  /** Connects as a NON-superuser owner, so row-level security really applies. */
  pool: Pool;
  url: string;
  drop: () => Promise<void>;
}

/** Creates a throwaway database on the server named by DATABASE_ADMIN_URL and migrates it. */
export async function createTestDb(): Promise<TestDb> {
  loadDotEnv();
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  if (!adminUrl) {
    throw new Error(
      'DATABASE_ADMIN_URL must point at a PostgreSQL server for integration tests (set it in .env or your shell)',
    );
  }
  const admin = new Pool({ connectionString: adminUrl, max: 1 });
  const name = `market_ai_test_${randomBytes(4).toString('hex')}`;
  const password = randomBytes(12).toString('hex');
  const { rows } = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [APP_ROLE]);
  if (rows.length === 0) {
    await admin.query(`CREATE ROLE ${APP_ROLE} LOGIN NOSUPERUSER NOCREATEROLE NOBYPASSRLS`);
  }
  await admin.query(`ALTER ROLE ${APP_ROLE} PASSWORD '${password}'`);
  // Managed servers (Neon, RDS...) give the connecting role CREATEROLE but not
  // membership in roles it creates, and CREATE DATABASE ... OWNER needs SET ROLE.
  // PostgreSQL 16+ syntax first, the older plain GRANT as a fallback; a superuser
  // does not need either, so failures here are not fatal.
  try {
    await admin.query(`GRANT ${APP_ROLE} TO CURRENT_USER WITH INHERIT TRUE, SET TRUE`);
  } catch {
    try {
      await admin.query(`GRANT ${APP_ROLE} TO CURRENT_USER`);
    } catch {
      /* already a member or a superuser */
    }
  }
  await admin.query(`CREATE DATABASE ${name} OWNER ${APP_ROLE}`);

  const u = new URL(adminUrl);
  u.username = APP_ROLE;
  u.password = password;
  u.pathname = `/${name}`;
  const url = u.toString();
  const pool = new Pool({ connectionString: url, max: 5 });
  await runMigrations(pool);

  return {
    pool,
    url,
    drop: async () => {
      await pool.end();
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}
