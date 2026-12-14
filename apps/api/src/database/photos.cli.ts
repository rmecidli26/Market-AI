import { Pool } from 'pg';
import { loadEnv } from '../config/env';
import { withTenant } from './tenant';

/**
 * Looks up real product photos on Open Food Facts (a free, open product database) and stores the image LINK on the
 * product (no image is copied). Run it on your own computer, it needs internet.
 *   pnpm db:photos                  shows which photo would be set for every product without one (nothing is changed)
 *   pnpm db:photos --yes            saves the matches
 *   pnpm db:photos --yes --all      also replaces photos that are already set
 *   pnpm db:photos --company=CODE   picks another company by its code
 * A photo is accepted only when the product's name and the found product's name share most of their words, so a wrong
 * product is better left without a photo (the drawn picture is shown instead). Always read the dry-run list first.
 */
const STOP = new Set(['ml', 'l', 'g', 'kq', 'kg', 'qr', 'ədəd', 'pet', 'şüşə', 'banka', 'paket', 'pack', 'the', 'and', 've']);
const words = (s: string) =>
  s
    .toLocaleLowerCase('az')
    .replace(/[^\p{L}\p{N} ]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !/^\d+$/.test(w) && !STOP.has(w));
const score = (a: string, b: string) => {
  const wa = words(a);
  const wb = new Set(words(b));
  if (!wa.length) return 0;
  return wa.filter((w) => wb.has(w) || [...wb].some((x) => x.startsWith(w) || w.startsWith(x))).length / wa.length;
};

async function find(name: string): Promise<{ url: string; found: string; score: number } | null> {
  const q = words(name).join(' ');
  const res = await fetch(
    `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=8&fields=product_name,brands,image_front_url`,
    { headers: { 'user-agent': 'MarketAI-photo-lookup/1.0 (store management project)' } },
  );
  if (!res.ok) throw new Error(`Open Food Facts answered ${res.status}`);
  const body = (await res.json()) as { products?: { product_name?: string; brands?: string; image_front_url?: string }[] };
  let best: { url: string; found: string; score: number } | null = null;
  for (const p of body.products ?? []) {
    if (!p.image_front_url || !p.product_name) continue;
    const label = `${p.brands ?? ''} ${p.product_name}`;
    const s = score(name, label);
    if (!best || s > best.score) best = { url: p.image_front_url, found: label.trim(), score: s };
  }
  return best && best.score >= 0.6 ? best : null;
}

async function main(): Promise<void> {
  const env = loadEnv();
  const args = process.argv.slice(2);
  const yes = args.includes('--yes');
  const all = args.includes('--all');
  const code = args.find((a) => a.startsWith('--company='))?.slice('--company='.length);
  const pool = new Pool({ connectionString: env.DATABASE_URL });
  try {
    console.log(`Database: ${new URL(env.DATABASE_URL).host}`);
    const company = await withTenant(pool, { platformAdmin: true }, async (c) => {
      const r = (
        await c.query(
          code
            ? `SELECT id, code, name FROM companies WHERE code = $1 AND deleted_at IS NULL`
            : `SELECT id, code, name FROM companies WHERE is_demo AND deleted_at IS NULL ORDER BY created_at LIMIT 1`,
          code ? [code] : [],
        )
      ).rows[0];
      if (!r) throw new Error('Company not found (use --company=CODE)');
      return r as { id: string; code: string; name: string };
    });
    const variants = await withTenant(pool, { companyId: company.id }, async (c) =>
      (
        await c.query<{ id: string; full_name: string }>(
          `SELECT id, full_name FROM product_variants WHERE company_id = $1 AND deleted_at IS NULL ${all ? '' : `AND (image_url IS NULL OR image_url = '')`} ORDER BY full_name`,
          [company.id],
        )
      ).rows,
    );
    console.log(`Company: ${company.name} (${company.code}), products to look up: ${variants.length}`);
    let ok = 0;
    for (const v of variants) {
      let m: Awaited<ReturnType<typeof find>> = null;
      try {
        m = await find(v.full_name);
      } catch (e) {
        console.log(`  ! ${v.full_name}: ${e instanceof Error ? e.message : e}`);
      }
      if (m) {
        ok++;
        console.log(`  ✓ ${v.full_name}  ->  ${m.found} (${Math.round(m.score * 100)}%)\n      ${m.url}`);
        if (yes) await withTenant(pool, { companyId: company.id }, (c) => c.query(`UPDATE product_variants SET image_url = $2 WHERE id = $1`, [v.id, m!.url]));
      } else console.log(`  - ${v.full_name}: no safe match, the drawn picture stays`);
      await new Promise((r) => setTimeout(r, 700)); // be gentle with the free service
    }
    console.log(`${ok} of ${variants.length} matched.${yes ? ' Saved.' : ' Nothing saved. Add --yes to save.'}`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
