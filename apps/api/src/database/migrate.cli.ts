import { Pool } from 'pg';
import { loadEnv } from '../config/env';
import { runMigrations } from './migrator';

async function main(): Promise<void> {
  const env = loadEnv();
  const pool = new Pool({ connectionString: env.DATABASE_URL });
  try {
    const { applied, skipped } = await runMigrations(pool);
    console.log(`Applied ${applied.length} migration(s): ${applied.join(', ') || 'none'}`);
    console.log(`Already applied: ${skipped.length}`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
