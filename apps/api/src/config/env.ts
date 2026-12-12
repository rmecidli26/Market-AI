import { z } from 'zod';
import { loadDotEnv } from './dotenv';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** Port to listen on. Hosting platforms (Render, Railway) give it as PORT; API_PORT wins when both are set. */
  API_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  /**
   * Read-only demo preview for the console before login exists. Never active in production.
   * Unset = on in development, off otherwise. Accepts true/false, 1/0, yes/no, any case.
   */
  PREVIEW_API_ENABLED: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(['true', 'false', '1', '0', 'yes', 'no']))
    .transform((v) => v === 'true' || v === '1' || v === 'yes')
    .optional(),
  /** Secret for OTP hashing. Required in production; a fixed development value is used otherwise. */
  APP_SECRET: z.string().min(16).optional(),
  /** SMTP email delivery. When SMTP_HOST is empty, emails are logged (development only). */
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default('Market AI <no-reply@market-ai.local>'),
  SMTP_SECURE: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(['true', 'false']))
    .transform((v) => v === 'true')
    .default(false),
  /**
   * How many proxies in front of the API to trust for the client IP (X-Forwarded-For). Locally the console
   * proxy runs on the same machine ("loopback"). Behind Vercel → Render use 2. Used for per-IP login limits.
   */
  TRUST_PROXY: z.string().trim().default('loopback'),
  /**
   * Opt-in for a DEMO deployment without working email: also print login codes in the server log.
   * Anyone who can read the log can sign in, so never enable it for real data.
   */
  DEMO_SHOW_OTP_IN_LOGS: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(['true', 'false']))
    .transform((v) => v === 'true')
    .default(false),
  /**
   * Temporary demo sign-in: any email signs in without password or email code (a new email gets a
   * Company Admin account). Turn off (false) before real data goes in.
   */
  OPEN_LOGIN: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(['true', 'false']))
    .transform((v) => v === 'true')
    .default(false),
  /**
   * How people sign in:
   *   email_otp    = email (or account code) + a one-time code sent to that email. No password. Only allowed
   *                  emails: active users added on the Employees page and emails in access-emails.txt / ACCESS_EMAILS.
   *   password_otp = password + a one-time code sent to the user's email.
   *   open         = allowed emails sign in without any code (temporary demo only, same as OPEN_LOGIN=true).
   * Unset: "open" when OPEN_LOGIN=true, otherwise "password_otp" (the behaviour before this setting existed).
   */
  LOGIN_MODE: z.string().trim().toLowerCase().pipe(z.enum(['email_otp', 'password_otp', 'open'])).optional(),
  /** Origin allowed to call the API from a browser, e.g. http://localhost:3000 */
  CONSOLE_ORIGIN: z.string().url().default('http://localhost:3000'),
});

export type Env = z.infer<typeof EnvSchema>;

export let loadedEnvFile: string | undefined;

/** Parses and validates environment variables. Fails fast with a readable message. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (source === process.env) loadedEnvFile = loadDotEnv();
  const parsed = EnvSchema.safeParse(
    source.API_PORT || !source.PORT ? source : { ...source, API_PORT: source.PORT },
  );
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(
      `Invalid environment configuration: ${issues}. ` +
        'Copy .env.example to .env in the repository root and fill it in, or set the variables in your shell.',
    );
  }
  if (parsed.data.NODE_ENV === 'production' && !parsed.data.APP_SECRET) {
    throw new Error('APP_SECRET must be set in production');
  }
  return parsed.data;
}

export type LoginMode = 'email_otp' | 'password_otp' | 'open';

/** The effective sign-in mode (see LOGIN_MODE). */
export function loginMode(env: Env): LoginMode {
  return env.LOGIN_MODE ?? (env.OPEN_LOGIN ? 'open' : 'password_otp');
}

export function appSecret(env: Env): string {
  return env.APP_SECRET ?? 'development-only-secret-change-me';
}
