import { otpEmail } from '../notify/otp-email';
import { accessList } from './access-list';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import { AuditService } from '../audit/audit.service';
import { appSecret, loadEnv, loginMode } from '../config/env';
import { Db, one, rows, type Tx } from '../common/db.service';
import type { AuthUser } from '../common/auth-user';
import { MailService } from '../notify/mail.service';

export const SESSION_COOKIE = 'ma_session';
export const LIMITS = {
  maxPasswordFailures: 5,
  lockMinutes: 15,
  otpValidMinutes: 5,
  otpMaxAttempts: 5,
  otpSendsPer15Min: 3,
  otpSendsPerIpPerHour: 20,
  pendingSessionMinutes: 10,
  idleMinutes: 30,
  absoluteHours: 12,
};

export interface ClientInfo {
  ip: string | null;
  userAgent: string | null;
}

const PASSWORD_NOT_SET = 'Bu hesab üçün hələ şifrə yaradılmayıb. Emailinizə kod göndərək, təsdiqləyib şifrənizi yaradın.';
const ALREADY_HAS_PASSWORD = 'Bu hesabın artıq şifrəsi var: email və şifrə ilə daxil olun. Şifrəni unutmusunuzsa, giriş səhifəsində "Şifrəni unutdum" düyməsini basın.';
const NOT_ALLOWED = 'Bu email üçün giriş icazəsi yoxdur. Adminə yazın: sizi İşçilər bölməsinə və ya access-emails.txt faylına əlavə etsin.';
const GENERIC = 'Email / Account ID or password is incorrect';
const CANNOT_SEND = 'The sign-in code could not be sent: email delivery is not working. Contact your administrator.';

export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

export function homeFor(role: string): string {
  return (
    {
      super_admin: '/dashboard',
      company_admin: '/dashboard',
      branch_manager: '/dashboard',
      branch_employee: '/tasks',
    }[role] ?? '/dashboard'
  );
}

export async function hashPassword(pw: string): Promise<string> {
  return argonHash(pw, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
}

export function validatePassword(pw: string): string | null {
  if (pw.length < 10) return 'Password must be at least 10 characters';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Password must contain letters and digits';
  return null;
}

@Injectable()
export class AuthService {
  private readonly log = new Logger('Auth');
  private readonly env = loadEnv();
  private readonly ipSends = new Map<string, number[]>();

  constructor(
    private readonly db: Db,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  private otpHash(sessionId: string, code: string): Buffer {
    return createHmac('sha256', appSecret(this.env)).update(`${sessionId}:${code}`).digest();
  }

  private async event(
    c: Tx,
    e: { userId?: string | null; companyId?: string | null; identifier: string; event: string },
    info: ClientInfo,
  ) {
    await c.query(
      `INSERT INTO login_events (user_id, company_id, identifier, event, ip, user_agent) VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        e.userId ?? null,
        e.companyId ?? null,
        e.identifier.slice(0, 200),
        e.event,
        info.ip,
        info.userAgent,
      ],
    );
  }

  /**
   * The access rule shared by the email sign-in modes. Allowed are: active users in the database (added on
   * the Employees page, matched by email or account code) and emails in access-emails.txt / ACCESS_EMAILS.
   * A listed email without an account gets one (role and branch from the list); the first sign-in into an
   * empty database also creates the company. Anyone else is refused and the attempt is logged.
   */
  private async findOrProvision(
    c: Tx,
    ident: string,
    info: ClientInfo,
  ): Promise<{ user: { id: string; company_id: string | null; email: string; status: string; role: string; locked_until: Date | null } } | { error: string }> {
    let u = await one(
      c,
      `SELECT u.id, u.company_id, u.email, u.status, u.locked_until, r.code AS role FROM users u JOIN roles r ON r.id = u.role_id
        WHERE u.deleted_at IS NULL AND (lower(u.email) = lower($1) OR upper(u.account_code) = upper($1))`,
      [ident],
    );
    if (u) return { user: u };
    // Not in the database: only emails written in access-emails.txt / ACCESS_EMAILS may get an account.
    const entry = accessList().get(ident.toLowerCase());
    if (!entry) {
      await this.event(c, { userId: null, companyId: null, identifier: ident, event: 'unknown_account' }, info);
      return { error: NOT_ALLOWED };
    }
    let co = await one(c, `SELECT id FROM companies WHERE deleted_at IS NULL ORDER BY is_demo DESC, created_at LIMIT 1`);
    if (!co) {
      // Empty database (real data will be imported): the first sign-in creates the company.
      co = await one(c, `INSERT INTO companies (code, name) VALUES ('MARKET', 'Mənim marketim') RETURNING id`);
      await c.query(`INSERT INTO company_settings (company_id) VALUES ($1) ON CONFLICT DO NOTHING`, [co.id]);
      await c.query(`INSERT INTO branches (company_id, code, name, city) VALUES ($1, 'MRK', 'Mərkəzi filial', 'Bakı')`, [co.id]);
    }
    const branch = entry.branchCode ? await one(c, `SELECT id FROM branches WHERE company_id = $1 AND code = $2 AND deleted_at IS NULL`, [co.id, entry.branchCode]) : null;
    if (entry.branchCode && !branch) return { error: `Branch ${entry.branchCode} from access-emails.txt does not exist` };
    const role = await one(c, `SELECT id FROM roles WHERE company_id IS NULL AND code = $1`, [entry.role]);
    const name = ident.split('@')[0]!.replace(/[._-]+/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
    u = await one(
      c,
      `INSERT INTO users (company_id, branch_id, role_id, full_name, email, status) VALUES ($1, $2, $3, $4, $5, 'active')
       RETURNING id, company_id, email, status, locked_until, $6::text AS role`,
      [co.id, branch?.id ?? null, role.id, name, entry.email, entry.role],
    );
    await this.audit.record(c, { companyId: co.id, actorUserId: u.id, action: 'user.created', entityType: 'user', entityId: u.id, after: { email: entry.email, role: entry.role, via: 'access-emails.txt' } });
    return { user: u };
  }

  /**
   * Open sign-in (LOGIN_MODE=open / OPEN_LOGIN=true): no password and no email code, but only for allowed
   * emails (see findOrProvision). Disabled users stay out.
   */
  async openLogin(identifier: string, info: ClientInfo): Promise<{ token: string; home: string }> {
    const ident = identifier.trim();
    const r = await this.db.platform(async (c) => {
      const f = await this.findOrProvision(c, ident, info);
      if ('error' in f) return f;
      const u = f.user;
      if (u.status === 'disabled') return { error: GENERIC };
      const token = randomBytes(32).toString('base64url');
      const s = await one(
        c,
        `INSERT INTO user_sessions (user_id, company_id, token_hash, state, ip, user_agent, activated_at, expires_at)
         VALUES ($1, $2, $3, 'active', $4, $5, now(), now() + make_interval(hours => $6)) RETURNING id`,
        [u.id, u.company_id, hashToken(token), info.ip, info.userAgent, LIMITS.absoluteHours],
      );
      await c.query(`UPDATE users SET last_login_at = now(), failed_login_count = 0, locked_until = NULL, status = CASE WHEN status IN ('pending', 'locked') THEN 'active' ELSE status END WHERE id = $1`, [u.id]);
      await this.event(c, { userId: u.id, companyId: u.company_id, identifier: ident, event: 'otp_ok' }, info);
      await this.audit.record(c, { companyId: u.company_id, actorUserId: u.id, action: 'auth.login', entityType: 'session', entityId: s.id, ip: info.ip, userAgent: info.userAgent, after: { via: 'OPEN_LOGIN' } });
      return { token, home: homeFor(u.role) };
    });
    if ('error' in r) throw new HttpException({ message: r.error }, HttpStatus.UNAUTHORIZED);
    return r;
  }

  /**
   * Email + one-time code (LOGIN_MODE=email_otp), step 1. Only allowed emails (see findOrProvision) get a
   * code, and it is always sent to the email stored for that user, never to an address typed by the visitor
   * (an account code therefore also sends to the stored email). Step 2 is verifyOtp, as in password mode.
   */
  async emailLogin(
    identifier: string,
    info: ClientInfo,
    opts: { activation?: boolean; reset?: boolean } = {},
  ): Promise<{ token: string; maskedEmail: string; otpExpiresInSec: number }> {
    if (!this.mail.configured && this.env.NODE_ENV === 'production' && !this.env.DEMO_SHOW_OTP_IN_LOGS) {
      throw new HttpException({ message: CANNOT_SEND }, HttpStatus.SERVICE_UNAVAILABLE);
    }
    const ident = identifier.trim();
    const outcome = await this.db.platform(async (c) => {
      const f = await this.findOrProvision(c, ident, info);
      if ('error' in f) return { error: f.error, status: HttpStatus.UNAUTHORIZED };
      const u = f.user;
      if (u.status === 'disabled') {
        await this.event(c, { userId: u.id, companyId: u.company_id, identifier: ident, event: 'disabled_account' }, info);
        return { error: NOT_ALLOWED, status: HttpStatus.UNAUTHORIZED };
      }
      // Forgot password stays open while locked: the emailed code proves the email, and a verified code clears the lock.
      if (!opts.reset && u.locked_until && new Date(u.locked_until) > new Date()) {
        await this.event(c, { userId: u.id, companyId: u.company_id, identifier: ident, event: 'locked' }, info);
        return { error: 'Account is temporarily locked after failed attempts. Try again later.', status: HttpStatus.LOCKED };
      }
      if (opts.activation) {
        // First-password setup only: once a password exists, the emailed code alone never opens the account.
        const p = await one(c, `SELECT password_hash IS NOT NULL AS has FROM users WHERE id = $1`, [u.id]);
        if (p?.has) return { error: ALREADY_HAS_PASSWORD, status: HttpStatus.CONFLICT };
      }
      const token = randomBytes(32).toString('base64url');
      const s = await one(
        c,
        `INSERT INTO user_sessions (user_id, company_id, token_hash, state, ip, user_agent, expires_at, password_reset)
         VALUES ($1, $2, $3, 'otp_pending', $4, $5, now() + make_interval(mins => $6), $7) RETURNING id`,
        [u.id, u.company_id, hashToken(token), info.ip, info.userAgent, LIMITS.pendingSessionMinutes, !!opts.reset],
      );
      const sent = await this.issueOtp(c, u, s.id, info, ident, !!opts.reset);
      if ('error' in sent) return sent;
      return { token, maskedEmail: maskEmail(u.email), otpExpiresInSec: LIMITS.otpValidMinutes * 60 };
    });
    if ('error' in outcome) throw new HttpException({ message: outcome.error }, outcome.status);
    return outcome;
  }

  /** Step 1: password. On success creates an otp_pending session and emails a code. */
  async login(
    identifier: string,
    password: string,
    info: ClientInfo,
  ): Promise<{ token: string; maskedEmail: string; otpExpiresInSec: number }> {
    const ident = identifier.trim();
    // Each outcome commits its own record (failures must be stored even though we answer with an error).
    const outcome = await this.db.platform(async (c) => {
      // Same access rule as the email modes: database users and emails in access-emails.txt / ACCESS_EMAILS.
      const f = await this.findOrProvision(c, ident, info);
      const u =
        'error' in f
          ? null
          : await one(
              c,
              `SELECT id, company_id, email, status, password_hash, failed_login_count, locked_until, full_name
                 FROM users WHERE id = $1`,
              [f.user.id],
            );
      if (!u) {
        await argonVerify(
          '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$J0Hyl3k0iHIn6pk9n1FNeQ',
          password,
        ).catch(() => false);
        return { error: GENERIC };
      }
      if (u.status === 'disabled') {
        await this.event(
          c,
          { userId: u.id, companyId: u.company_id, identifier: ident, event: 'disabled_account' },
          info,
        );
        return { error: GENERIC };
      }
      if (u.locked_until && new Date(u.locked_until) > new Date()) {
        await this.event(
          c,
          { userId: u.id, companyId: u.company_id, identifier: ident, event: 'locked' },
          info,
        );
        return {
          error: 'Account is temporarily locked after failed attempts. Try again later.',
          status: HttpStatus.LOCKED,
        };
      }
      if (!u.password_hash) {
        // Allowed account that has never chosen a password: it is set up once through the emailed code.
        await this.event(c, { userId: u.id, companyId: u.company_id, identifier: ident, event: 'password_fail' }, info);
        return { error: PASSWORD_NOT_SET, status: HttpStatus.CONFLICT, code: 'PASSWORD_NOT_SET' };
      }
      const ok = await argonVerify(u.password_hash, password).catch(() => false);
      if (!ok) {
        const fails = u.failed_login_count + 1;
        const lock = fails >= LIMITS.maxPasswordFailures;
        await c.query(
          `UPDATE users SET failed_login_count = $2, locked_until = CASE WHEN $3 THEN now() + make_interval(mins => $4) ELSE locked_until END,
                  status = CASE WHEN $3 THEN 'locked' ELSE status END WHERE id = $1`,
          [u.id, lock ? 0 : fails, lock, LIMITS.lockMinutes],
        );
        await this.event(
          c,
          {
            userId: u.id,
            companyId: u.company_id,
            identifier: ident,
            event: lock ? 'locked' : 'password_fail',
          },
          info,
        );
        if (lock && u.company_id) {
          await c.query(
            `INSERT INTO security_alerts (company_id, user_id, kind, severity, title, details)
             VALUES ($1, $2, 'account_locked', 'medium', $3, $4)`,
            [
              u.company_id,
              u.id,
              `Account locked after ${LIMITS.maxPasswordFailures} failed passwords: ${u.full_name}`,
              JSON.stringify({ ip: info.ip }),
            ],
          );
        }
        return { error: GENERIC };
      }
      await c.query(
        `UPDATE users SET failed_login_count = 0, locked_until = NULL, status = CASE WHEN status = 'locked' THEN 'active' ELSE status END WHERE id = $1`,
        [u.id],
      );
      await this.event(
        c,
        { userId: u.id, companyId: u.company_id, identifier: ident, event: 'password_ok' },
        info,
      );
      const token = randomBytes(32).toString('base64url');
      const s = await one(
        c,
        `INSERT INTO user_sessions (user_id, company_id, token_hash, state, ip, user_agent, expires_at)
         VALUES ($1, $2, $3, 'otp_pending', $4, $5, now() + make_interval(mins => $6)) RETURNING id`,
        [
          u.id,
          u.company_id,
          hashToken(token),
          info.ip,
          info.userAgent,
          LIMITS.pendingSessionMinutes,
        ],
      );
      const sent = await this.issueOtp(c, u, s.id, info, ident);
      if ('error' in sent) return sent;
      return {
        token,
        maskedEmail: maskEmail(u.email),
        otpExpiresInSec: LIMITS.otpValidMinutes * 60,
      };
    });
    if ('error' in outcome)
      throw new HttpException(
        { message: outcome.error, code: (outcome as any).code },
        (outcome as any).status ?? HttpStatus.UNAUTHORIZED,
      );
    return outcome;
  }

  private async issueOtp(
    c: Tx,
    u: { id: string; company_id: string | null; email: string },
    sessionId: string,
    info: ClientInfo,
    ident: string,
    reset = false,
  ): Promise<{ ok: true } | { error: string; status: number }> {
    const recent = await one(
      c,
      `SELECT count(*)::int AS n FROM otp_verifications WHERE user_id = $1 AND created_at > now() - interval '15 minutes'`,
      [u.id],
    );
    const ipKey = info.ip ?? 'unknown';
    const now = Date.now();
    const ipList = (this.ipSends.get(ipKey) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.n >= LIMITS.otpSendsPer15Min || ipList.length >= LIMITS.otpSendsPerIpPerHour) {
      await this.event(
        c,
        { userId: u.id, companyId: u.company_id, identifier: ident, event: 'otp_rate_limited' },
        info,
      );
      return {
        error: 'Too many codes requested. Wait 15 minutes and try again.',
        status: HttpStatus.TOO_MANY_REQUESTS,
      };
    }
    ipList.push(now);
    this.ipSends.set(ipKey, ipList);
    await c.query(
      `UPDATE otp_verifications SET voided_at = now() WHERE user_id = $1 AND consumed_at IS NULL AND voided_at IS NULL`,
      [u.id],
    );
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await c.query(
      `INSERT INTO otp_verifications (user_id, session_id, code_hash, expires_at) VALUES ($1, $2, $3, now() + make_interval(mins => $4))`,
      [u.id, sessionId, this.otpHash(sessionId, code), LIMITS.otpValidMinutes],
    );
    const mailBody = otpEmail({ code, minutes: LIMITS.otpValidMinutes, purpose: reset ? 'reset' : 'login' });
    const delivery = await this.mail.send(c, u.company_id, u.email, mailBody.subject, mailBody.text, code, mailBody.html);
    if (
      (!this.mail.configured && this.env.NODE_ENV === 'development') ||
      this.env.DEMO_SHOW_OTP_IN_LOGS
    ) {
      this.log.warn(
        `${this.env.DEMO_SHOW_OTP_IN_LOGS ? 'DEMO_SHOW_OTP_IN_LOGS' : 'DEV ONLY (no SMTP)'}: OTP for ${u.email} is ${code}`,
      );
    }
    // Never tell someone "code sent" when it was not: a failed send, or no SMTP in production (unless the
    // DEMO_SHOW_OTP_IN_LOGS opt-in prints it), voids the code and reports the problem.
    const undeliverable =
      delivery === 'failed' ||
      (delivery === 'logged_only' && this.env.NODE_ENV === 'production' && !this.env.DEMO_SHOW_OTP_IN_LOGS);
    if (undeliverable) {
      await c.query(`UPDATE otp_verifications SET voided_at = now() WHERE session_id = $1 AND consumed_at IS NULL`, [sessionId]);
      await this.event(c, { userId: u.id, companyId: u.company_id, identifier: ident, event: 'otp_send_failed' }, info);
      return { error: CANNOT_SEND, status: HttpStatus.SERVICE_UNAVAILABLE };
    }
    await this.event(
      c,
      { userId: u.id, companyId: u.company_id, identifier: ident, event: 'otp_sent' },
      info,
    );
    return { ok: true };
  }

  async resendOtp(token: string, info: ClientInfo): Promise<{ maskedEmail: string }> {
    const r = await this.db.platform(async (c) => {
      const s = await one(
        c,
        `SELECT s.id, s.password_reset, u.id AS user_id, u.company_id, u.email FROM user_sessions s JOIN users u ON u.id = s.user_id
                               WHERE s.token_hash = $1 AND s.state = 'otp_pending' AND s.expires_at > now()`,
        [hashToken(token)],
      );
      if (!s) return { error: 'Sign in again', status: HttpStatus.UNAUTHORIZED };
      const sent = await this.issueOtp(
        c,
        { id: s.user_id, company_id: s.company_id, email: s.email },
        s.id,
        info,
        s.email,
        !!s.password_reset,
      );
      if ('error' in sent) return sent;
      return { maskedEmail: maskEmail(s.email) };
    });
    if ('error' in r) throw new HttpException({ message: r.error }, r.status);
    return r;
  }

  /** Step 2: code. On success rotates the token and activates the session. */
  async verifyOtp(
    token: string,
    code: string,
    info: ClientInfo,
  ): Promise<{ token: string; home: string }> {
    const r = await this.db.platform(async (c) => {
      const s = await one(
        c,
        `SELECT s.id, s.user_id, u.company_id, u.email, r.code AS role FROM user_sessions s
           JOIN users u ON u.id = s.user_id JOIN roles r ON r.id = u.role_id
          WHERE s.token_hash = $1 AND s.state = 'otp_pending' AND s.expires_at > now()`,
        [hashToken(token)],
      );
      if (!s) return { error: 'Session expired. Sign in again.', status: HttpStatus.UNAUTHORIZED };
      const otp = await one(
        c,
        `SELECT id, code_hash, attempts, expires_at FROM otp_verifications
          WHERE session_id = $1 AND consumed_at IS NULL AND voided_at IS NULL ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [s.id],
      );
      if (!otp)
        return { error: 'No valid code. Request a new code.', status: HttpStatus.BAD_REQUEST };
      if (new Date(otp.expires_at) <= new Date()) {
        await c.query(`UPDATE otp_verifications SET voided_at = now() WHERE id = $1`, [otp.id]);
        return { error: 'Code expired. Request a new code.', status: HttpStatus.BAD_REQUEST };
      }
      const expected: Buffer = otp.code_hash;
      const given = this.otpHash(s.id, /^\d{6}$/.test(code) ? code : 'invalid');
      if (!timingSafeEqual(expected, given)) {
        const attempts = otp.attempts + 1;
        const voided = attempts >= LIMITS.otpMaxAttempts;
        await c.query(
          `UPDATE otp_verifications SET attempts = $2, voided_at = CASE WHEN $3 THEN now() END WHERE id = $1`,
          [otp.id, attempts, voided],
        );
        await this.event(
          c,
          {
            userId: s.user_id,
            companyId: s.company_id,
            identifier: s.email,
            event: voided ? 'otp_void' : 'otp_fail',
          },
          info,
        );
        if (voided) {
          await c.query(
            `UPDATE user_sessions SET state = 'revoked', revoked_at = now(), revoke_reason = 'otp_attempts' WHERE id = $1`,
            [s.id],
          );
          return { error: 'Too many wrong codes. Sign in again.', status: HttpStatus.UNAUTHORIZED };
        }
        return {
          error: `Wrong code. Attempts left: ${LIMITS.otpMaxAttempts - attempts}`,
          status: HttpStatus.BAD_REQUEST,
          attemptsLeft: LIMITS.otpMaxAttempts - attempts,
        };
      }
      await c.query(
        `UPDATE otp_verifications SET consumed_at = now(), attempts = attempts + 1 WHERE id = $1`,
        [otp.id],
      );
      const fresh = randomBytes(32).toString('base64url');
      await c.query(
        `UPDATE user_sessions SET token_hash = $2, state = 'active', activated_at = now(), last_seen_at = now(),
                expires_at = now() + make_interval(hours => $3) WHERE id = $1`,
        [s.id, hashToken(fresh), LIMITS.absoluteHours],
      );
      await c.query(
        `UPDATE users SET last_login_at = now(), status = CASE WHEN status = 'pending' THEN 'active' ELSE status END WHERE id = $1`,
        [s.user_id],
      );
      await this.event(
        c,
        { userId: s.user_id, companyId: s.company_id, identifier: s.email, event: 'otp_ok' },
        info,
      );
      await this.audit.record(c, {
        companyId: s.company_id,
        actorUserId: s.user_id,
        action: 'auth.login',
        entityType: 'session',
        entityId: s.id,
        ip: info.ip,
        userAgent: info.userAgent,
      });
      return { token: fresh, home: homeFor(s.role) };
    });
    if ('error' in r)
      throw new HttpException(
        { message: r.error, attemptsLeft: (r as any).attemptsLeft },
        (r as any).status ?? HttpStatus.UNAUTHORIZED,
      );
    return r;
  }

  /** Resolves an active session to the user with effective permissions. Applies idle and absolute timeouts. */
  async resolve(token: string): Promise<AuthUser | null> {
    return this.db.platform(async (c) => {
      const s = await one(
        c,
        `SELECT s.id AS session_id, s.last_seen_at, u.id, u.account_code, u.full_name, u.email, u.company_id, u.branch_id,
                u.status, u.theme, u.preferred_locale, u.must_change_password, (u.password_hash IS NOT NULL) AS password_set, s.password_reset, r.code AS role, r.scope, co.name AS company_name, br.name AS branch_name
           FROM user_sessions s JOIN users u ON u.id = s.user_id JOIN roles r ON r.id = u.role_id
           LEFT JOIN companies co ON co.id = u.company_id LEFT JOIN branches br ON br.id = u.branch_id
          WHERE s.token_hash = $1 AND s.state = 'active' AND s.expires_at > now() AND u.deleted_at IS NULL`,
        [hashToken(token)],
      );
      if (!s) return null;
      if (
        s.status === 'disabled' ||
        Date.now() - new Date(s.last_seen_at).getTime() > LIMITS.idleMinutes * 60_000
      ) {
        await c.query(
          `UPDATE user_sessions SET state = 'expired', revoked_at = now(), revoke_reason = 'idle_or_disabled' WHERE id = $1`,
          [s.session_id],
        );
        return null;
      }
      await c.query(
        `UPDATE user_sessions SET last_seen_at = now() WHERE id = $1 AND last_seen_at < now() - interval '30 seconds'`,
        [s.session_id],
      );
      const perms = await rows<{ code: string; effect: string }>(
        c,
        `SELECT p.code, 'grant' AS effect FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id JOIN users u ON u.role_id = rp.role_id WHERE u.id = $1
         UNION ALL
         SELECT p.code, up.effect FROM user_permissions up JOIN permissions p ON p.id = up.permission_id WHERE up.user_id = $1`,
        [s.id],
      );
      const set = new Set(perms.filter((p) => p.effect === 'grant').map((p) => p.code));
      for (const p of perms) if (p.effect === 'deny') set.delete(p.code);
      return {
        id: s.id,
        sessionId: s.session_id,
        accountCode: s.account_code,
        fullName: s.full_name,
        email: s.email,
        companyId: s.company_id,
        branchId: s.branch_id,
        role: s.role,
        scope: s.scope,
        permissions: set,
        theme: s.theme,
        locale: s.preferred_locale,
        // Without passwords (email_otp / open) there is nothing to change, so the flag must not block anyone.
        // In password mode a user without a password yet (first sign-in by emailed code) must create one first.
        mustChangePassword: loginMode(this.env) === 'password_otp' && (s.must_change_password || !s.password_set || s.password_reset),
        passwordReset: !!s.password_reset,
        passwordSet: !!s.password_set,
        companyName: s.company_name,
        branchName: s.branch_name,
      };
    });
  }

  async logout(token: string, info: ClientInfo): Promise<void> {
    await this.db.platform(async (c) => {
      const s = await one(
        c,
        `UPDATE user_sessions SET state = 'revoked', revoked_at = now(), revoke_reason = 'logout' WHERE token_hash = $1 AND state IN ('active','otp_pending') RETURNING user_id, company_id`,
        [hashToken(token)],
      );
      if (s)
        await this.event(
          c,
          { userId: s.user_id, companyId: s.company_id, identifier: '', event: 'logout' },
          info,
        );
    });
  }

  async changePassword(user: AuthUser, current: string, next: string): Promise<void> {
    const problem = validatePassword(next);
    if (problem) throw new HttpException({ message: problem }, HttpStatus.BAD_REQUEST);
    await this.db.platform(async (c) => {
      const u = await one(c, `SELECT password_hash FROM users WHERE id = $1`, [user.id]);
      if (current === next)
        throw new HttpException(
          { message: 'New password must differ from the current one' },
          HttpStatus.BAD_REQUEST,
        );
      // The first password (account set up through the emailed code) has no current one to check.
      if (u?.password_hash && !user.passwordReset && !(await argonVerify(u.password_hash, current).catch(() => false)))
        throw new UnauthorizedException('Current password is incorrect');
      await c.query(
        `UPDATE users SET password_hash = $2, password_changed_at = now(), must_change_password = false WHERE id = $1`,
        [user.id, await hashPassword(next)],
      );
      await c.query(`UPDATE user_sessions SET password_reset = false WHERE id = $1`, [user.sessionId]);
      await c.query(
        `UPDATE user_sessions SET state = 'revoked', revoked_at = now(), revoke_reason = 'password_changed' WHERE user_id = $1 AND id <> $2 AND state = 'active'`,
        [user.id, user.sessionId],
      );
      await this.audit.record(c, {
        companyId: user.companyId,
        actorUserId: user.id,
        action: 'auth.password_changed',
        entityType: 'user',
        entityId: user.id,
      });
    });
  }
}

export function maskEmail(email: string): string {
  const [name, domain] = email.split('@');
  return `${name.slice(0, 2)}${'*'.repeat(Math.max(1, name.length - 2))}@${domain}`;
}
