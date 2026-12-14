/**
 * Offline demo mode: the console runs without the API and without a database.
 * Every /api/v1 request is answered in the browser from public/demo-data.json, a snapshot of the DEMO company
 * taken from a running system. Changes (save, approve, …) are accepted but not stored.
 * Turned on only when the app is started with NEXT_PUBLIC_OFFLINE_DEMO=1 (`pnpm demo`).
 */
export const OFFLINE_DEMO = process.env.NEXT_PUBLIC_OFFLINE_DEMO === '1';

type Data = Record<string, any>;
let data: Promise<Data> | null = null;
// The 7 MB snapshot lives in public/ and is fetched only in offline demo mode, so it is not part of the build
// (before, it made the Render build and server start slow and memory hungry).
const load = () => (data ??= fetch('/demo-data.json').then((r) => r.json() as Promise<Data>));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function keyOf(url: URL, drop: string[] = []): string {
  const q = [...url.searchParams.entries()]
    .filter(([k, v]) => v !== '' && !drop.includes(k))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  return url.pathname.replace(/^\/api\/v1/, '') + (q ? `?${q}` : '');
}

async function answer(url: URL, method: string, body: any): Promise<Response> {
  const d = await load();
  const path = url.pathname.replace(/^\/api\/v1/, '');
  if (method === 'GET') {
    if (path === '/auth/me') {
      let theme: string | null = null;
      try {
        theme = localStorage.getItem('ma-theme');
      } catch {
        /* ignore */
      }
      return json({ ...d['/auth/me'], theme: theme ?? d['/auth/me'].theme });
    }
    if (path === '/auth/config') return json({ openLogin: true, mode: 'open' });
    // Detailed analysis: snapshots exist for common searches; pick the closest one.
    if (path === '/analytics/products') {
      const q = (url.searchParams.get('q') ?? '').trim().toLocaleLowerCase('az');
      const days = url.searchParams.get('days') ?? '90';
      const snaps = Object.keys(d).filter((k) => k.startsWith('/analytics/products?') && k.includes(`days=${days}`));
      const termOf = (k: string) => (new URLSearchParams(k.split('?')[1]).get('q') ?? '').toLocaleLowerCase('az');
      const hit =
        snaps.find((k) => termOf(k) === q) ??
        (q ? snaps.find((k) => termOf(k).includes(q) || (termOf(k) && q.includes(termOf(k)))) : undefined);
      if (hit) return json({ ...d[hit], term: url.searchParams.get('q') ?? '' });
      const all = d[snaps.find((k) => !termOf(k)) ?? ''];
      return json(all ? { ...all, term: q, variants: [] } : { variants: [] });
    }
    if (path.endsWith('/image')) return new Response(null, { status: 404 });
    // Product search: filter the full list here.
    if (path === '/catalog/variants') {
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const g = url.searchParams.get('groupId');
      const list = (d['/catalog/variants'] as any[]).filter(
        (v) => (!q || `${v.full_name} ${v.sku} ${v.barcode ?? ''}`.toLowerCase().includes(q)) && (!g || v.group_id === g),
      );
      return json(list);
    }
    // One product's batches: filter the full stock list.
    if (path === '/inventory/batches' && url.searchParams.get('variantId') && !(keyOf(url) in d)) {
      const id = url.searchParams.get('variantId');
      return json(((d['/inventory/batches'] ?? []) as any[]).filter((b) => b.variant_id === id));
    }
    if (path === '/inventory/batches' && url.searchParams.get('q')) {
      const q = url.searchParams.get('q')!.toLowerCase();
      const base = d[keyOf(url, ['q', 'branchId'])] ?? d['/inventory/batches?within=60'] ?? [];
      return json((base as any[]).filter((b) => `${b.full_name} ${b.lot_number} ${b.sku}`.toLowerCase().includes(q)));
    }
    for (const k of [keyOf(url), keyOf(url, ['branchId']), keyOf(url, ['branchId', 'q', 'severity', 'state', 'status'])]) {
      if (k in d) return json(d[k]);
    }
    if (path in d) return json(d[path]);
    return json({ message: 'Bu məlumat bazasız demo rejimində yoxdur.' }, 404);
  }
  // Writes: accepted, not stored.
  if (path === '/auth/login') return json({ otpRequired: false, home: '/dashboard' });
  if (path === '/auth/otp/verify') return json({ ok: true, home: '/dashboard' });
  if (path === '/me/preferences') return json({ ok: true });
  if (path === '/import/preview')
    return json({ jobId: 'demo', kind: body?.kind, total: 0, valid: 0, invalid: 1, actions: {}, summary: null, sample: [],
      errors: [{ line: 0, message: 'Bazasız demo rejimində fayl yüklənmir. Faylı real sistemdə (pnpm dev) yoxlayın.' }] });
  if (path === '/ai/run') return json({ analysed: 0, proposed: 0, monitored: 0 });
  if (!['/auth/logout', '/notifications/read-all'].includes(path) && !path.startsWith('/notifications/')) {
    const { toast } = await import('@/components/ui');
    toast('Bazasız demo rejimi: dəyişiklik saxlanmadı.');
  }
  return json({ ok: true, id: body?.id ?? 'demo', created: false });
}

let installed = false;
export function installOfflineDemo(): void {
  if (!OFFLINE_DEMO || installed || typeof window === 'undefined') return;
  installed = true;
  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.origin);
    if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/v1/')) return real(input, init);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    let body: any = null;
    try {
      body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    } catch {
      /* ignore */
    }
    await new Promise((r) => setTimeout(r, 80)); // feels like a real request
    return answer(url, method, body);
  };
}
