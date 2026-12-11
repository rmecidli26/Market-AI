import { Pool } from 'pg';
import { loadEnv } from '../config/env';
import { seedDemo } from './seed-demo';

async function main(): Promise<void> {
  const env = loadEnv();
  if (env.NODE_ENV === 'production') throw new Error('Refusing to load demo data in production');
  const pool = new Pool({ connectionString: env.DATABASE_URL });
  try {
    // Full realistic catalog by default; `--small` (or DEMO_CATALOG=small) loads the 12-product test set.
    const catalog = process.argv.includes('--small') || process.env.DEMO_CATALOG === 'small' ? 'small' : 'full';
    const started = Date.now();
    console.log(`Loading the ${catalog} demo catalog into ${new URL(env.DATABASE_URL).host} …`);
    const r = await seedDemo(pool, { catalog });
    console.log(`Done in ${Math.round((Date.now() - started) / 1000)} s.`);
    console.log(`DEMO data ready (clearly labelled, not real): ${r.branches} branches, ${r.users} users, ${r.products} products, ${r.batches} new batches, ${r.sales} new sales rows.`);
    console.log(`Demo password for every DEMO account: ${r.password}  (set DEMO_PASSWORD in .env to change it)`);
    console.log('Sign in with e.g. leyla.hasanova@demo.market-ai.test (Company Admin). Without SMTP the login code is printed in the API console.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
