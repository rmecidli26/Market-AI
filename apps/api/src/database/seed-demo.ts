import type { Pool, PoolClient } from 'pg';
import { hashPassword } from '../auth/auth.service';
import { CATEGORIES, GROUPS, ITEMS, SUBCATEGORIES, parseSize, sizeLabel } from './market-catalog';
import { withTenant } from './tenant';

export const DEMO_COMPANY_CODE = 'DEMO';
export const DEFAULT_DEMO_PASSWORD = 'MarketDemo2026';

/** Valid EAN-13 in the 200–299 "in-store" range, so demo codes never match real retail products. */
export function demoEan(n: number): string {
  const body = `20${String(n).padStart(10, '0')}`;
  const sum = body.split('').map(Number).reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return body + ((10 - (sum % 10)) % 10);
}

/** Small deterministic PRNG so every demo load looks the same. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const PRODUCTS: { group: [string, string]; brand: string; category: [string, number]; name: string; full: string; variant: string; sku: string; size: [number, string]; cost: number; price: number; shelf: number; perDay: number }[] = [
  { group: ['COCA-COLA', 'Coca-Cola'], brand: 'Coca-Cola', category: ['İçkilər', 40], name: 'Coca-Cola Original', full: 'Coca-Cola Original 0.5 L', variant: 'Original', sku: 'CC-ORIG-05', size: [0.5, 'l'], cost: 70, price: 120, shelf: 180, perDay: 14 },
  { group: ['COCA-COLA', 'Coca-Cola'], brand: 'Coca-Cola', category: ['İçkilər', 40], name: 'Coca-Cola Original', full: 'Coca-Cola Original 1 L', variant: 'Original', sku: 'CC-ORIG-1L', size: [1, 'l'], cost: 110, price: 180, shelf: 180, perDay: 18 },
  { group: ['COCA-COLA', 'Coca-Cola'], brand: 'Coca-Cola', category: ['İçkilər', 40], name: 'Coca-Cola Zero', full: 'Coca-Cola Zero 1 L', variant: 'Zero', sku: 'CC-ZERO-1L', size: [1, 'l'], cost: 115, price: 185, shelf: 180, perDay: 7 },
  { group: ['COCA-COLA', 'Coca-Cola'], brand: 'Coca-Cola', category: ['İçkilər', 40], name: 'Coca-Cola Original', full: 'Coca-Cola Original 2 L', variant: 'Original', sku: 'CC-ORIG-2L', size: [2, 'l'], cost: 180, price: 290, shelf: 180, perDay: 9 },
  { group: ['FINAL', 'Final süd məhsulları'], brand: 'Final', category: ['Süd məhsulları', 50], name: 'Final süd 3.2%', full: 'Final süd 3.2% 1 L', variant: '3.2%', sku: 'FN-MILK-1L', size: [1, 'l'], cost: 145, price: 220, shelf: 10, perDay: 22 },
  { group: ['FINAL', 'Final süd məhsulları'], brand: 'Final', category: ['Süd məhsulları', 50], name: 'Final kefir 2.5%', full: 'Final kefir 2.5% 1 L', variant: '2.5%', sku: 'FN-KEFIR-1L', size: [1, 'l'], cost: 150, price: 230, shelf: 12, perDay: 11 },
  { group: ['FINAL', 'Final süd məhsulları'], brand: 'Final', category: ['Süd məhsulları', 50], name: 'Final qatıq', full: 'Final qatıq 500 q', variant: 'Klassik', sku: 'FN-QATIQ-500', size: [500, 'g'], cost: 90, price: 145, shelf: 14, perDay: 9 },
  { group: ['FINAL', 'Final süd məhsulları'], brand: 'Final', category: ['Süd məhsulları', 50], name: 'Final kəsmik', full: 'Final kəsmik 9% 400 q', variant: '9%', sku: 'FN-KESMIK-400', size: [400, 'g'], cost: 210, price: 330, shelf: 15, perDay: 5 },
  { group: ['CHOREK', 'Çörək və un məmulatları'], brand: 'Bakı Çörək', category: ['Çörək', 60], name: 'Ağ çörək', full: 'Ağ çörək 600 q', variant: 'Klassik', sku: 'BR-WHITE-600', size: [600, 'g'], cost: 35, price: 60, shelf: 3, perDay: 40 },
  { group: ['CHOREK', 'Çörək və un məmulatları'], brand: 'Bakı Çörək', category: ['Çörək', 60], name: 'Tam taxıl çörək', full: 'Tam taxıl çörək 500 q', variant: 'Tam taxıl', sku: 'BR-WHOLE-500', size: [500, 'g'], cost: 60, price: 110, shelf: 4, perDay: 12 },
  { group: ['TOYUQ', 'Toyuq məhsulları'], brand: 'Ferma', category: ['Ət və toyuq', 45], name: 'Toyuq filesi', full: 'Toyuq filesi 1 kq', variant: 'Soyudulmuş', sku: 'CH-FILLET-1KG', size: [1, 'kg'], cost: 620, price: 890, shelf: 6, perDay: 6 },
  { group: ['MEYVE', 'Meyvə şirələri'], brand: 'Sirab', category: ['İçkilər', 40], name: 'Alma şirəsi', full: 'Alma şirəsi 1 L', variant: 'Alma', sku: 'JC-APPLE-1L', size: [1, 'l'], cost: 140, price: 230, shelf: 120, perDay: 4 },
];

/**
 * Inserts clearly labelled DEMO data (is_demo = true, company code DEMO, employees on @demo.market-ai.test, sales source 'demo').
 * It is not real business data and must never be loaded into a production tenant.
 * Idempotent for the company, branches and users; the catalog, stock and sales are created once.
 */
export async function seedDemo(pool: Pool, opts: { password?: string; catalog?: 'small' | 'full' } = {}): Promise<{ companyId: string; branches: number; users: number; products: number; batches: number; sales: number; password: string }> {
  const password = opts.password ?? (process.env.DEMO_PASSWORD || undefined) ?? DEFAULT_DEMO_PASSWORD;
  const hash = await hashPassword(password);
  return withTenant(pool, { platformAdmin: true }, async (c) => {
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO companies (code, name, is_demo) VALUES ($1, 'Market AI', true)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [DEMO_COMPANY_CODE],
    );
    const companyId = rows[0]!.id;
    await c.query(`INSERT INTO company_settings (company_id) VALUES ($1) ON CONFLICT DO NOTHING`, [companyId]);
    const branches = [
      ['NRM', 'Nərimanov', 'Bakı', 'Təbriz küç.', 40.4093, 49.8671],
      ['YSL', 'Yasamal', 'Bakı', 'Şərifzadə küç.', 40.3837, 49.8155],
      ['SMG', 'Sumqayıt', 'Sumqayıt', 'Sülh küç.', 40.5897, 49.6686],
      ...(opts.catalog === 'full'
        ? ([
            ['XTI', 'Xətai', 'Bakı', 'Babək pr.', 40.3836, 49.8854],
            ['GNC', 'Gənclik', 'Bakı', 'Atatürk pr.', 40.4005, 49.8512],
          ] as const)
        : []),
    ] as const;
    for (const [code, name, city, address, lat, lng] of branches) {
      await c.query(
        `INSERT INTO branches (company_id, code, name, city, address, latitude, longitude) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (company_id, code) DO UPDATE SET address = EXCLUDED.address`,
        [companyId, code, name, city, address, lat, lng],
      );
    }
    const branchIds = new Map((await c.query(`SELECT code, id FROM branches WHERE company_id = $1`, [companyId])).rows.map((r) => [r.code, r.id]));
    const roleId = async (code: string) => (await c.query<{ id: string }>('SELECT id FROM roles WHERE company_id IS NULL AND code = $1', [code])).rows[0]!.id;
    const users = [
      ['company_admin', null, 'Leyla Həsənova', 'leyla.hasanova@demo.market-ai.test'],
      ['company_admin', null, 'Elvin Babayev (HQ təsdiq)', 'elvin.babayev@demo.market-ai.test'],
      ['branch_manager', 'NRM', 'Rəşad Quliyev', 'rashad.guliyev@demo.market-ai.test'],
      ['branch_employee', 'NRM', 'Nigar Əliyeva', 'nigar.aliyeva@demo.market-ai.test'],
      ['branch_manager', 'YSL', 'Tural Məmmədov', 'tural.mammadov@demo.market-ai.test'],
      ['branch_employee', 'SMG', 'Aytən Kərimova', 'ayten.kerimova@demo.market-ai.test'],
    ] as const;
    for (const [role, branch, fullName, email] of users) {
      await c.query(
        `INSERT INTO users (company_id, branch_id, role_id, full_name, email, password_hash, status) VALUES ($1, $2, $3, $4, $5, $6, 'active')
         ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, status = 'active', failed_login_count = 0, locked_until = NULL`,
        [companyId, branch ? branchIds.get(branch) : null, await roleId(role), fullName, email, hash],
      );
    }

    const already = (await c.query(`SELECT count(*)::int AS n FROM product_variants WHERE company_id = $1`, [companyId])).rows[0].n;
    let batches = 0;
    let sales = 0;
    if (already === 0 && opts.catalog === 'full') {
      const admin = (await c.query(`SELECT id FROM users WHERE email = $1`, [users[0][3]])).rows[0].id;
      const res = await seedFullCatalog(c, companyId, branchIds, admin);
      batches = res.batches;
      sales = res.sales;
    } else if (already === 0) {
      const r = rng(20261209);
      const admin = (await c.query(`SELECT id FROM users WHERE email = $1`, [users[0][3]])).rows[0].id;
      const today = (await c.query(`SELECT (now() AT TIME ZONE 'Asia/Baku')::date::text AS d`)).rows[0].d as string;
      const day = (offset: number) => new Date(Date.parse(today) + offset * 86_400_000).toISOString().slice(0, 10);
      const branchFactor: Record<string, number> = { NRM: 1.25, YSL: 1, SMG: 0.7 };
      for (const [idx, p] of PRODUCTS.entries()) {
        const brand = await upsertReturning(c, `INSERT INTO brands (company_id, name) VALUES ($1, $2) ON CONFLICT (company_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [companyId, p.brand]);
        const cat = (await c.query(`SELECT id FROM categories WHERE company_id = $1 AND parent_id IS NULL AND name = $2`, [companyId, p.category[0]])).rows[0]?.id ??
          (await c.query(`INSERT INTO categories (company_id, name, max_discount_pct) VALUES ($1, $2, $3) RETURNING id`, [companyId, p.category[0], p.category[1]])).rows[0].id;
        const group = await upsertReturning(c, `INSERT INTO product_groups (company_id, brand_id, code, name) VALUES ($1, $2, $3, $4) ON CONFLICT (company_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [companyId, brand, p.group[0], p.group[1]]);
        const product = await upsertReturning(c, `INSERT INTO products (company_id, group_id, brand_id, category_id, name) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (company_id, group_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [companyId, group, brand, cat, p.name]);
        const v = (await c.query(
          `INSERT INTO product_variants (company_id, product_id, sku, full_name, variant, size_value, size_unit, purchase_price, cost_price, selling_price, shelf_life_days)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $10) RETURNING id`,
          [companyId, product, p.sku, p.full, p.variant, p.size[0], p.size[1], p.cost, p.price, p.shelf],
        )).rows[0].id;
        await c.query(`INSERT INTO product_barcodes (company_id, variant_id, barcode, kind, is_primary) VALUES ($1, $2, $3, 'ean13', true)`, [companyId, v, demoEan(1000 + idx)]);
        await c.query(`INSERT INTO price_history (company_id, variant_id, price, source, valid_from) VALUES ($1, $2, $3, 'demo', now() - interval '90 days')`, [companyId, v, p.price]);
        for (const [code, bid] of branchIds) {
          await c.query(`INSERT INTO branch_inventory (company_id, branch_id, variant_id, min_stock, shelf_location) VALUES ($1, $2, $3, $4, $5)`, [companyId, bid, v, Math.round(p.perDay * 2), `R${1 + (idx % 6)}-${1 + (idx % 4)}`]);
          const f = branchFactor[code] ?? 1;
          // 90 days of sales with a weekly pattern; two short promo windows give real price variation.
          const sl = { d: [] as string[], q: [] as number[], p: [] as number[], disc: [] as number[] };
          for (let k = 90; k >= 1; k--) {
            const d = day(-k);
            const wd = new Date(d).getUTCDay();
            const weekly = wd === 5 || wd === 6 ? 1.3 : wd === 0 ? 1.15 : 0.9;
            const promo = (k >= 40 && k <= 45) || (k >= 12 && k <= 15);
            const price = promo ? Math.round((p.price * 0.85) / 5) * 5 : p.price;
            const lift = promo ? Math.pow(0.85, -2) : 1;
            const q = Math.max(0, Math.round(p.perDay * f * weekly * lift * (0.75 + r() * 0.5)));
            if (q === 0) continue;
            sl.d.push(d);
            sl.q.push(q);
            sl.p.push(price);
            sl.disc.push(promo ? q * (p.price - price) : 0);
          }
          // One statement per product and branch instead of one per day: far fewer round trips to a remote server.
          if (sl.q.length) {
            await c.query(
              `INSERT INTO sales_history (company_id, branch_id, variant_id, sold_on, quantity, unit_price, revenue, discount, source)
               SELECT $1, $2, $3, d, q, p, q * p, disc, 'demo' FROM unnest($4::date[], $5::int[], $6::bigint[], $7::bigint[]) AS x(d, q, p, disc)`,
              [companyId, bid, v, sl.d, sl.q, sl.p, sl.disc],
            );
            sales += sl.q.length;
          }
          // Stock: one near-expiry batch (sometimes overstocked), one fresh batch.
          const nearDays = Math.min(p.shelf - 1, [1, 2, 4, 6, 9][Math.floor(r() * 5)]!);
          const overstock = r() < 0.45 ? 2.2 : 0.8;
          const plan = [
            { lot: `D${idx}${code}A`, expires: day(nearDays), qty: Math.max(4, Math.round(p.perDay * f * nearDays * overstock)) },
            { lot: `D${idx}${code}B`, expires: day(Math.max(nearDays + 3, Math.round(p.shelf * 0.9))), qty: Math.round(p.perDay * f * 7) },
          ];
          for (const b of plan) {
            const batch = (await c.query(
              `INSERT INTO product_batches (company_id, branch_id, variant_id, lot_number, manufactured_on, expires_on, purchase_price, quantity_received, quantity_on_hand)
               VALUES ($1, $2, $3, $4, $5::date - $6::int, $5, $7, $8, $8) RETURNING id`,
              [companyId, bid, v, b.lot, b.expires, p.shelf, p.cost, b.qty],
            )).rows[0].id;
            await c.query(
              `INSERT INTO stock_movements (company_id, branch_id, batch_id, variant_id, movement_type, quantity, quantity_before, quantity_after, reason_code, note, actor_user_id)
               VALUES ($1, $2, $3, $4, 'receipt', $5, 0, $5, 'receipt', 'DEMO opening stock', $6)`,
              [companyId, bid, batch, v, b.qty, admin],
            );
            batches++;
          }
        }
      }
    }
    const products = (await c.query(`SELECT count(*)::int AS n FROM product_variants WHERE company_id = $1`, [companyId])).rows[0].n;
    return { companyId, branches: branches.length, users: users.length, products, batches, sales, password };
  });
}

async function upsertReturning(c: PoolClient, sql: string, params: unknown[]): Promise<string> {
  return (await c.query(sql, params)).rows[0].id;
}

/** Price ending like a shop's: 1.87 → 1.89, 2.31 → 2.29. */
const shopPrice = (q: number) => Math.max(9, Math.round(q / 10) * 10 - 1);

/**
 * The realistic catalog (market-catalog.ts): ~170 products in 19 groups, 5 branches,
 * 90 days of daily sales and a price history with price rises and promotions.
 * Uses bulk inserts so it also loads quickly into a remote database such as Neon.
 */
const TRANSLIT: Record<string, string> = { ə: 'e', ö: 'o', ü: 'u', ı: 'i', ş: 's', ç: 'c', ğ: 'g', â: 'a', 'İ': 'i' };
/** 'Final günəbaxan yağı', '1 l' → 'FINAL-GUNEBAXAN-YAGI-1L' */
export function skuOf(name: string, size: string): string {
  const words = name
    .replace(/[İəöüışçğâ]/g, (ch) => TRANSLIT[ch] ?? ch)
    .replace(/[ƏÖÜŞÇĞ]/g, (ch) => (TRANSLIT[ch.toLowerCase()] ?? ch).toUpperCase())
    .toUpperCase()
    .replace(/[^A-Z0-9%]+/g, ' ')
    .replace(/%/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4);
  const [n, u] = parseSize(size);
  const sz = u === 'pcs' ? (n === 1 ? '' : `${n}AD`) : `${n}${{ ml: 'ML', l: 'L', g: 'G', kg: 'KG' }[u]}`;
  return [...words, sz].filter(Boolean).join('-');
}

async function seedFullCatalog(c: PoolClient, companyId: string, branchIds: Map<string, string>, admin: string): Promise<{ batches: number; sales: number }> {
  const r = rng(20261211);
  const between = (a: number, b: number) => a + r() * (b - a);
  const int = (a: number, b: number) => Math.floor(between(a, b + 1));
  const today = (await c.query(`SELECT (now() AT TIME ZONE 'Asia/Baku')::date::text AS d`)).rows[0].d as string;
  const day = (offset: number) => new Date(Date.parse(today) + offset * 86_400_000).toISOString().slice(0, 10);
  const branchFactor: Record<string, number> = { NRM: 1.25, YSL: 1, SMG: 0.7, XTI: 1.1, GNC: 0.9 };
  const DAYS = 90;
  // Store traffic shared by every product on a day: weather, paydays, a slow upward trend and the
  // December run-up. Without it the per-product noise averages out and the totals look artificial.
  const dayFactor = new Map<number, number>();
  for (let k = DAYS; k >= 1; k--) {
    const d = new Date(Date.parse(today) - k * 86_400_000);
    const dom = d.getUTCDate();
    const trend = 1 + (DAYS - k) * 0.0009;
    const payday = dom <= 2 || dom === 15 || dom === 16 ? 1.07 : 1;
    const december = d.getUTCMonth() === 11 ? 1 + dom * 0.006 : 1;
    const weather = r() < 0.1 ? between(0.78, 0.9) : r() < 0.06 ? between(1.08, 1.18) : 1;
    dayFactor.set(k, trend * payday * december * weather * between(0.9, 1.1));
  }
  const WEEKDAY = [1.1, 0.93, 0.9, 0.94, 0.97, 1.06, 1.2]; // Sun..Sat
  const branchDay = new Map<string, Map<number, number>>();
  const branchWeek = new Map<string, number[]>();
  for (const code of branchIds.keys()) {
    const m = new Map<number, number>();
    for (let k = DAYS; k >= 1; k--) m.set(k, between(0.9, 1.1));
    branchDay.set(code, m);
    branchWeek.set(code, WEEKDAY.map((w) => w * between(0.95, 1.05)));
  }
  // Category tree: top-level categories, then subcategories under them (products point at the subcategory).
  const cats = new Map<string, string>();
  const catId = async (name: string, max: number, parent: string | null) =>
    (await c.query(`SELECT id FROM categories WHERE company_id = $1 AND parent_id IS NOT DISTINCT FROM $2 AND name = $3`, [companyId, parent, name])).rows[0]?.id ??
    (await c.query(`INSERT INTO categories (company_id, parent_id, name, max_discount_pct) VALUES ($1, $2, $3, $4) RETURNING id`, [companyId, parent, name, max])).rows[0].id;
  for (const [name, max] of Object.entries(CATEGORIES)) cats.set(name, await catId(name, max, null));
  for (const [sub, top] of Object.entries(SUBCATEGORIES)) cats.set(sub, await catId(sub, CATEGORIES[top]!, cats.get(top)!));
  const brands = new Map<string, string>();
  const brandId = async (name: string) => {
    if (!brands.has(name)) brands.set(name, await upsertReturning(c, `INSERT INTO brands (company_id, name) VALUES ($1, $2) ON CONFLICT (company_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [companyId, name]));
    return brands.get(name)!;
  };
  const groups = new Map<string, { id: string; g: (typeof GROUPS)[number]; median: number }>();
  for (const g of GROUPS) {
    const prices = ITEMS.filter((i) => i[0] === g.code).map((i) => i[5] ?? i[4]).sort((a, b) => a - b);
    const firstBrand = ITEMS.find((i) => i[0] === g.code)![1];
    const id = await upsertReturning(c, `INSERT INTO product_groups (company_id, brand_id, code, name) VALUES ($1, $2, $3, $4) ON CONFLICT (company_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [companyId, g.code === 'COCA-COLA' ? await brandId(firstBrand) : null, g.code, g.name]);
    groups.set(g.code, { id, g, median: prices[Math.floor(prices.length / 2)]! });
  }

  let batches = 0;
  let sales = 0;
  const seenSku = new Set<string>();
  for (const [idx, [gcode, brand, name, size, priceAzn, oldAzn, shelfOverride]] of ITEMS.entries()) {
    const { id: groupId, g, median } = groups.get(gcode)!;
    const [sizeValue, sizeUnit] = parseSize(size);
    const label = sizeLabel(size);
    const full = label ? `${name} ${label}` : name;
    // Readable SKU: brand/name words + size, e.g. FINAL-GUNEBAXAN-YAGI-1L
    let sku = skuOf(name, size);
    for (let n = 2; seenSku.has(sku); n++) sku = `${skuOf(name, size)}-${n}`;
    seenSku.add(sku);
    const current = Math.round(priceAzn * 100);
    const regular = Math.round((oldAzn ?? priceAzn) * 100);
    const shelf = shelfOverride ?? g.shelf;
    // Cost: regular price minus the category margin, always below today's shelf price.
    const cost = Math.min(Math.round(regular * (1 - g.margin * between(0.85, 1.15))), Math.round(current * 0.93));

    // ---- price history (company-wide shelf price) ----
    const rise = r() < 0.4 ? { at: int(40, 80), from: shopPrice(regular / between(1.04, 1.11)) } : null;
    const promos: { from: number; to: number; pct: number }[] = [];
    for (let n = int(0, 2), i = 0; i < n; i++) {
      const from = int(22, 85);
      promos.push({ from, to: from - int(4, 8), pct: between(0.1, 0.2) });
    }
    const promoNow = oldAzn ? int(6, 18) : 0; // today's promotion started this many days ago
    const priceAt = (k: number): { price: number; promo: boolean } => {
      if (oldAzn && k <= promoNow) return { price: current, promo: true };
      const base = rise && k > rise.at ? rise.from : regular;
      const p = promos.find((w) => k <= w.from && k >= w.to);
      return p ? { price: shopPrice(base * (1 - p.pct)), promo: true } : { price: base, promo: false };
    };
    const ph: { from: number; price: number; promo: boolean }[] = [];
    for (let k = DAYS; k >= 0; k--) {
      const p = priceAt(k);
      if (!ph.length || ph[ph.length - 1]!.price !== p.price) ph.push({ from: k, ...p });
    }

    const brandRef = await brandId(brand);
    const product = await upsertReturning(c, `INSERT INTO products (company_id, group_id, brand_id, category_id, name) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (company_id, group_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [companyId, groupId, brandRef, cats.get(g.category), name]);
    const v = (await c.query(
      `INSERT INTO product_variants (company_id, product_id, sku, full_name, variant, size_value, size_unit, purchase_price, cost_price, selling_price, shelf_life_days)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $10) RETURNING id`,
      [companyId, product, sku, full, label || null, sizeValue, sizeUnit, cost, current, shelf],
    )).rows[0].id;
    await c.query(`INSERT INTO product_barcodes (company_id, variant_id, barcode, kind, is_primary) VALUES ($1, $2, $3, 'ean13', true)`, [companyId, v, demoEan(5000 + idx)]);
    await c.query(
      `INSERT INTO price_history (company_id, variant_id, price, source, valid_from, valid_to)
       SELECT $1, $2, p, 'demo', ($4::date - f)::timestamp AT TIME ZONE 'Asia/Baku', CASE WHEN t IS NULL THEN NULL ELSE ($4::date - t)::timestamp AT TIME ZONE 'Asia/Baku' END
         FROM unnest($3::bigint[], $5::int[], $6::int[]) AS x(p, f, t)`,
      [companyId, v, ph.map((x) => x.price), today, ph.map((x) => x.from), ph.map((_, i) => (i + 1 < ph.length ? ph[i + 1]!.from : null))],
    );

    // ---- daily sales per branch ----
    const itemFactor = between(0.55, 1.6) * Math.pow(median / (regular / 100), 0.45);
    const seasonal = ['SIRNIYYAT', 'CAY', 'QEHVE', 'MEYVE', 'COCA-COLA', 'LIMONAD', 'SIRE', 'KOLBASA'].includes(gcode);
    const s = { b: [] as string[], d: [] as string[], q: [] as number[], p: [] as number[], disc: [] as number[], uc: [] as number[] };
    // Purchase cost moved with the supplier price: before a price rise it was proportionally lower.
    const costAt = (k: number) => (rise && k > rise.at ? Math.round((cost * rise.from) / regular) : cost);
    const perDayByBranch = new Map<string, number>();
    for (const [code, bid] of branchIds) {
      const base = g.demand * itemFactor * (branchFactor[code] ?? 1);
      perDayByBranch.set(code, base);
      for (let k = DAYS; k >= 1; k--) {
        const d = day(-k);
        const wd = new Date(d).getUTCDay();
        const weekly = branchWeek.get(code)![wd]! * dayFactor.get(k)! * branchDay.get(code)!.get(k)!;
        const holiday = seasonal && k <= 14 ? 1.12 : 1;
        const { price, promo } = priceAt(k);
        const lift = Math.pow(price / regular, -2.2);
        const q = Math.max(0, Math.round(base * weekly * holiday * lift * between(0.7, 1.3)));
        if (q === 0) continue;
        s.b.push(bid);
        s.d.push(d);
        s.q.push(q);
        s.p.push(price);
        s.disc.push(promo && price < regular ? q * (regular - price) : 0);
        s.uc.push(costAt(k));
      }
    }
    if (s.q.length) {
      await c.query(
        `INSERT INTO sales_history (company_id, branch_id, variant_id, sold_on, quantity, unit_price, revenue, discount, unit_cost, source)
         SELECT $1, b, $2, d, q, p, q * p, disc, uc, 'demo' FROM unnest($3::uuid[], $4::date[], $5::int[], $6::bigint[], $7::bigint[], $8::bigint[]) AS x(b, d, q, p, disc, uc)`,
        [companyId, v, s.b, s.d, s.q, s.p, s.disc, s.uc],
      );
      sales += s.q.length;
    }

    // ---- shelf setup and stock ----
    const inv = { b: [] as string[], min: [] as number[], loc: [] as string[] };
    const bt = { b: [] as string[], lot: [] as string[], exp: [] as string[], qty: [] as number[] };
    for (const [code, bid] of branchIds) {
      const perDay = perDayByBranch.get(code)!;
      inv.b.push(bid);
      inv.min.push(Math.max(2, Math.round(perDay * 2)));
      inv.loc.push(`R${1 + (idx % 8)}-${1 + (idx % 5)}`);
      // Short-life goods always have a batch close to expiry; long-life goods only sometimes.
      const shortLife = shelf <= 30;
      const near = shortLife ? Math.min(shelf - 1, [1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 12, 14][int(0, 15)]!) : r() < 0.12 ? int(3, 18) : r() < 0.4 ? int(15, 30) : int(31, Math.max(32, Math.round(shelf * 0.6)));
      const overstock = r() < 0.4 ? between(1.6, 2.6) : between(0.5, 1);
      // Stock is sized against the days left (up to a month), so an overstocked batch is overstocked for real.
      const nearQty = Math.max(3, Math.round(perDay * Math.min(near, 30) * overstock));
      bt.b.push(bid, bid);
      bt.lot.push(`L${String(idx + 1).padStart(3, '0')}${code}A`, `L${String(idx + 1).padStart(3, '0')}${code}B`);
      bt.exp.push(day(Math.max(1, near)), day(Math.max(near + 3, Math.round(shelf * 0.9))));
      bt.qty.push(nearQty, Math.max(4, Math.round(perDay * Math.min(shelf, 10))));
    }
    await c.query(
      `INSERT INTO branch_inventory (company_id, branch_id, variant_id, min_stock, shelf_location)
       SELECT $1, b, $2, m, l FROM unnest($3::uuid[], $4::int[], $5::text[]) AS x(b, m, l)`,
      [companyId, v, inv.b, inv.min, inv.loc],
    );
    const made = await c.query(
      `INSERT INTO product_batches (company_id, branch_id, variant_id, lot_number, manufactured_on, expires_on, purchase_price, quantity_received, quantity_on_hand)
       SELECT $1, b, $2, l, e - $3::int, e, $4, q, q FROM unnest($5::uuid[], $6::text[], $7::date[], $8::int[]) AS x(b, l, e, q)
       RETURNING id, branch_id, quantity_on_hand`,
      [companyId, v, shelf, cost, bt.b, bt.lot, bt.exp, bt.qty],
    );
    await c.query(
      `INSERT INTO stock_movements (company_id, branch_id, batch_id, variant_id, movement_type, quantity, quantity_before, quantity_after, reason_code, note, actor_user_id)
       SELECT $1, b, id, $2, 'receipt', q, 0, q, 'receipt', 'DEMO opening stock', $3 FROM unnest($4::uuid[], $5::uuid[], $6::int[]) AS x(id, b, q)`,
      [companyId, v, admin, made.rows.map((x) => x.id), made.rows.map((x) => x.branch_id), made.rows.map((x) => x.quantity_on_hand)],
    );
    batches += made.rowCount ?? 0;
  }
  return { batches, sales };
}
