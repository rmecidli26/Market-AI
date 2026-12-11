/** Browser API client. Requests go to /api/v1 on the same origin; Next.js forwards them to the API (see next.config.mjs). */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body: any,
  ) {
    super(message);
  }
}

export async function api<T = any>(
  path: string,
  opts: { method?: string; body?: unknown } = {},
): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
    credentials: 'include',
    headers: opts.body === undefined ? undefined : { 'content-type': 'application/json' },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    cache: 'no-store',
  });
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    const msg = Array.isArray(body?.issues)
      ? body.issues.map((i: any) => `${i.path}: ${i.message}`).join('; ')
      : (body?.message ?? `HTTP ${res.status}`);
    throw new ApiError(res.status, typeof msg === 'string' ? msg : JSON.stringify(msg), body);
  }
  return body as T;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Reads a File as base64 (without the data: prefix) for the import endpoint. */
export function fileToBase64(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });
}
