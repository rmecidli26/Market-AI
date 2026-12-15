import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';

export const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

/**
 * Migrations that were corrected after they had already been applied somewhere. The key is the file, the values are the
 * SHA-256 of the earlier text that databases may still have recorded. A database that recorded one of them is accepted
 * and its record is moved to the corrected text; any other change to an applied migration is still rejected.
 *
 * 0023: the first text closed the platform context before inserting into role_permissions. A database whose role can
 * bypass row-level security (production) applied it fine; a database with a restricted role (the test database) refused
 * it. The corrected text keeps the context open for that insert; the effect on a database that already ran it is nil.
 */
export const ACCEPTED_EARLIER_CHECKSUMS: Record<string, string[]> = {
  '0023_journal_access.sql': ['4720c970f5bdc682af9ba44f141627d0c5d3d35c4d8402ddf998aa6e9591cdb2'],
};

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

/**
 * Applies SQL migrations in file-name order, each in its own transaction.
 * Already-applied files are checked by SHA-256 so an edited migration is caught
 * instead of silently diverging between environments.
 */
export async function runMigrations(pool: Pool, dir = MIGRATIONS_DIR): Promise<MigrationResult> {
  const files = (await readdir(dir)).filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort();
  const client = await pool.connect();
  const result: MigrationResult = { applied: [], skipped: [] };
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', ['schema_migrations']);
    const { rows } = await client.query<{ version: string; checksum: string }>(
      'SELECT version, checksum FROM schema_migrations',
    );
    const done = new Map(rows.map((r) => [r.version, r.checksum]));
    for (const file of files) {
      const sql = await readFile(path.join(dir, file), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const previous = done.get(file);
      if (previous) {
        if (previous !== checksum) {
          if (!ACCEPTED_EARLIER_CHECKSUMS[file]?.includes(previous)) {
            throw new Error(
              `Migration ${file} was changed after it was applied; add a new migration instead`,
            );
          }
          await client.query('UPDATE schema_migrations SET checksum = $2 WHERE version = $1', [file, checksum]);
        }
        result.skipped.push(file);
        continue;
      }
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [
          file,
          checksum,
        ]);
        await client.query('COMMIT');
        result.applied.push(file);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
      }
    }
    return result;
  } finally {
    await client
      .query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', ['schema_migrations'])
      .catch(() => undefined);
    client.release();
  }
}
