import type { NextFunction, Request, Response } from 'express';

/**
 * Web-attack protections applied to every API request (no extra packages needed):
 *  - security headers (no sniffing, no framing, no caching of private data, HSTS in production)
 *  - rate limits per IP: a general one and a much stricter one for sign-in
 *  - CSRF defence: requests that change data must be JSON (a hostile site's <form> cannot send JSON
 *    with the session cookie), on top of the SameSite cookie
 */

export function securityHeaders(prod: boolean) {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.removeHeader('X-Powered-By');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cache-Control', 'no-store');
    if (prod) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  };
}

type Bucket = { count: number; reset: number };

/** Fixed-window limiter kept in memory (one API instance). Returns 429 with Retry-After. */
export function rateLimit(opts: { windowMs: number; max: number; key?: (req: Request) => string; name: string }) {
  const buckets = new Map<string, Bucket>();
  let sweep = Date.now();
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (now - sweep > 60_000) {
      for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
      sweep = now;
    }
    const key = `${opts.name}:${opts.key ? opts.key(req) : req.ip}`;
    let b = buckets.get(key);
    if (!b || b.reset <= now) {
      b = { count: 0, reset: now + opts.windowMs };
      buckets.set(key, b);
    }
    b.count++;
    res.setHeader('RateLimit-Remaining', String(Math.max(0, opts.max - b.count)));
    if (b.count > opts.max) {
      res.setHeader('Retry-After', String(Math.ceil((b.reset - now) / 1000)));
      res.status(429).json({ message: 'Çox sayda sorğu. Bir az gözləyib yenidən cəhd edin.', code: 'RATE_LIMITED' });
      return;
    }
    next();
  };
}

/** Sign-in limit per email as well as per IP, so one account cannot be hammered from many addresses. */
export const loginKey = (req: Request) => {
  const id = (req.body as { identifier?: unknown } | undefined)?.identifier;
  return typeof id === 'string' ? id.trim().toLowerCase().slice(0, 200) : String(req.ip);
};

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function requireJson() {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!UNSAFE.has(req.method)) return next();
    const len = Number(req.headers['content-length'] ?? 0);
    const hasBody = len > 0 || req.headers['transfer-encoding'] !== undefined;
    if (hasBody && !req.is('application/json')) {
      res.status(415).json({ message: 'Only JSON requests are accepted.', code: 'UNSUPPORTED_MEDIA_TYPE' });
      return;
    }
    next();
  };
}
