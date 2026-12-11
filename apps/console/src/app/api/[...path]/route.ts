/**
 * Forwards every /api/... request from the browser to the NestJS API.
 *
 * The API address is read when the request arrives (API_INTERNAL_URL), not when the site is built,
 * so changing it on Render/Vercel only needs a restart. The session cookie stays first-party because
 * the browser only ever talks to this site.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const API = () => (process.env.API_INTERNAL_URL || `http://localhost:${process.env.API_PORT ?? 4000}`).trim().replace(/\/+$/, '');

// Hop-by-hop and length/encoding headers must not be copied: fetch sets them itself.
const DROP_REQ = new Set(['host', 'connection', 'content-length', 'accept-encoding', 'keep-alive', 'transfer-encoding', 'upgrade', 'expect']);
const DROP_RES = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive', 'set-cookie']);

async function forward(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const target = `${API()}${url.pathname}${url.search}`;
  const headers = new Headers();
  req.headers.forEach((v, k) => {
    if (!DROP_REQ.has(k)) headers.set(k, v);
  });
  const ip = req.headers.get('x-forwarded-for');
  if (ip) headers.set('x-forwarded-for', ip);
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  let res: Response;
  try {
    res = await fetch(target, {
      method: req.method,
      headers,
      body: hasBody ? await req.arrayBuffer() : undefined,
      redirect: 'manual',
      cache: 'no-store',
      // Free hosting plans put the API to sleep; waking it can take up to a minute.
      signal: AbortSignal.timeout(90_000),
    });
  } catch (e) {
    console.error(`API proxy: ${target} failed:`, e instanceof Error ? e.message : e);
    return Response.json(
      { message: 'Server cavab vermir (yəqin oyanır). 1 dəqiqə sonra yenidən cəhd edin.', code: 'API_UNREACHABLE' },
      { status: 502 },
    );
  }
  const out = new Headers();
  res.headers.forEach((v, k) => {
    if (!DROP_RES.has(k)) out.set(k, v);
  });
  for (const c of res.headers.getSetCookie()) out.append('set-cookie', c);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
}

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
export const HEAD = forward;
