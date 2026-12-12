import { randomInt } from 'node:crypto';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { hashPassword } from '../auth/auth.service';
import { CurrentUser, RequirePermissions, type AuthUser } from '../common/auth-user';
import { Db, one, rows, type Tx } from '../common/db.service';
import { parse } from '../common/http';
import { MailService } from '../notify/mail.service';
import { loadEnv, loginMode } from '../config/env';

export const THEMES = [
  'navy-gold',
  'forest-cream',
  'teal-cream',
  'navy-teal',
  'forest-green',
  'slate-blue',
  'graphite-sage',
  'plum-lavender',
  'midnight-cyan',
  'olive-sand',
  'burgundy-rose',
  'petrol-mint',
  'charcoal-cobalt',
] as const;
const ROLE_RANK: Record<string, number> = {
  branch_employee: 1,
  branch_manager: 2,
  company_admin: 3,
  super_admin: 4,
};

export function temporaryPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const all = letters + digits;
  const chars = [
    letters[randomInt(letters.length)],
    digits[randomInt(digits.length)],
    ...Array.from({ length: 10 }, () => all[randomInt(all.length)]),
  ];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

const UserCreate = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(200),
  role: z.enum(['company_admin', 'branch_manager', 'branch_employee']),
  branchId: z.string().uuid().optional().nullable(),
  locale: z.enum(['az', 'en', 'ru']).optional().nullable(),
});
const UserUpdate = UserCreate.partial().extend({
  status: z.enum(['active', 'disabled']).optional(),
});

@Injectable()
export class OrgService {
  /** With email sign-in there are no passwords: new employees get a welcome email instead of a temporary password. */
  private readonly passwordless = loginMode(loadEnv()) !== 'password_otp';

  constructor(
    private readonly db: Db,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  /** Companies visible to the user (row-level security: own company, or all for platform admins) with headline counts. */
  companies(u: AuthUser) {
    return this.db.tx(u, (c) =>
      rows(
        c,
        `SELECT co.id, co.code, co.name, co.status, co.default_currency, co.default_locale, co.timezone, co.is_demo, co.created_at,
                (SELECT count(*)::int FROM branches b WHERE b.company_id = co.id AND b.deleted_at IS NULL) AS branches,
                (SELECT count(*)::int FROM users us WHERE us.company_id = co.id AND us.status <> 'disabled') AS users,
                (SELECT count(*)::int FROM product_variants v WHERE v.company_id = co.id AND v.deleted_at IS NULL) AS products,
                (SELECT COALESCE(sum(revenue), 0)::bigint FROM sales_history sh WHERE sh.company_id = co.id AND sh.sold_on >= (now() AT TIME ZONE 'Asia/Baku')::date - 30) AS revenue_30d
           FROM companies co WHERE co.deleted_at IS NULL ORDER BY co.name`,
      ),
    );
  }

  // ---------- employees ----------
  users(u: AuthUser, q: { q?: string; branchId?: string; status?: string }) {
    return this.db.tx(u, (c) =>
      rows(
        c,
        `SELECT us.id, us.account_code, us.full_name, us.email, us.status, us.branch_id, br.name AS branch_name, r.code AS role, r.name AS role_name,
                us.last_login_at, us.created_at, us.must_change_password, us.locked_until,
                (SELECT count(*)::int FROM stock_movements sm WHERE sm.actor_user_id = us.id AND sm.created_at > now() - interval '30 days') AS movements_30d,
                (SELECT count(*)::int FROM security_alerts sa WHERE sa.user_id = us.id AND sa.state = 'open') AS open_alerts
           FROM users us JOIN roles r ON r.id = us.role_id LEFT JOIN branches br ON br.id = us.branch_id
          WHERE us.deleted_at IS NULL AND ($1::uuid IS NULL OR us.branch_id = $1)
            AND ($2::text IS NULL OR us.full_name ILIKE '%' || $2 || '%' OR us.email ILIKE '%' || $2 || '%' OR us.account_code ILIKE '%' || $2 || '%')
            AND ($3::text IS NULL OR us.status = $3)
          ORDER BY r.code = 'company_admin' DESC, br.name NULLS FIRST, us.full_name`,
        [u.scope === 'branch' ? u.branchId : q.branchId || null, q.q || null, q.status || null],
      ),
    );
  }

  userDetail(u: AuthUser, id: string) {
    return this.db.tx(u, async (c) => {
      const user = await one(
        c,
        `SELECT us.id, us.account_code, us.full_name, us.email, us.status, us.branch_id, br.name AS branch_name, r.code AS role, us.last_login_at, us.created_at, us.preferred_locale
                                   FROM users us JOIN roles r ON r.id = us.role_id LEFT JOIN branches br ON br.id = us.branch_id WHERE us.id = $1 AND us.deleted_at IS NULL`,
        [id],
      );
      if (!user) throw new NotFoundException();
      if (u.scope === 'branch' && user.branch_id !== u.branchId)
        throw new ForbiddenException('Not your branch');
      const logins = await rows(
        c,
        `SELECT event, ip::text, user_agent, created_at FROM login_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`,
        [id],
      );
      const movements = await rows(
        c,
        `SELECT sm.movement_type, sm.quantity, sm.reason_code, sm.created_at, v.full_name, pb.lot_number FROM stock_movements sm
                                         JOIN product_variants v ON v.id = sm.variant_id JOIN product_batches pb ON pb.id = sm.batch_id WHERE sm.actor_user_id = $1 ORDER BY sm.created_at DESC LIMIT 30`,
        [id],
      );
      const actions = await rows(
        c,
        `SELECT action, entity_type, entity_id, created_at FROM audit_logs WHERE actor_user_id = $1 ORDER BY id DESC LIMIT 30`,
        [id],
      );
      const alerts = await rows(
        c,
        `SELECT id, kind, severity, title, state, created_at FROM security_alerts WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
        [id],
      );
      return { ...user, logins, movements, actions, alerts };
    });
  }

  private async roleId(c: Tx, code: string) {
    return (await one(c, `SELECT id FROM roles WHERE company_id IS NULL AND code = $1`, [code]))
      .id as string;
  }

  private checkRank(actor: AuthUser, role: string) {
    if (ROLE_RANK[role] > ROLE_RANK[actor.role])
      throw new ForbiddenException('You cannot grant a role above your own');
  }

  createUser(u: AuthUser, b: z.infer<typeof UserCreate>) {
    this.checkRank(u, b.role);
    const branchRole = b.role !== 'company_admin';
    if (branchRole && !b.branchId) throw new BadRequestException('Branch roles need a branch');
    return this.db.tx(u, async (c) => {
      const exists = await this.db.platform(async (p) =>
        one(p, `SELECT 1 FROM users WHERE email = $1`, [b.email]),
      );
      if (exists) throw new ConflictException('This email is already used');
      const temp = this.passwordless ? null : temporaryPassword();
      const user = await one(
        c,
        `INSERT INTO users (company_id, branch_id, role_id, full_name, email, password_hash, status, preferred_locale, must_change_password)
         VALUES ($1, $2, $3, $4, $5, $6, 'active', $7, $8) RETURNING id, account_code`,
        [
          u.companyId,
          branchRole ? b.branchId : null,
          await this.roleId(c, b.role),
          b.fullName,
          b.email,
          temp ? await hashPassword(temp) : null,
          b.locale ?? null,
          temp !== null,
        ],
      );
      const delivery = temp === null
        ? await this.mail.send(
            c,
            u.companyId,
            b.email,
            'Market AI hesabınız / Your Market AI account',
            `Salam ${b.fullName},\n\nSizə Market AI-a giriş icazəsi verildi. Daxil olmaq üçün giriş səhifəsində bu emaili yazın: hər girişdə emailinizə birdəfəlik kod göndəriləcək. Şifrə lazım deyil.\nHesab kodunuz: ${user.account_code}\n\nYou now have access to Market AI. Sign in with this email address; a one-time code is emailed to you each time. No password is needed.\nAccount code: ${user.account_code}`,
          )
        : await this.mail.send(
        c,
        u.companyId,
        b.email,
        'Market AI hesabınız / Your Market AI account',
        `Salam ${b.fullName},\n\nHesab kodunuz: ${user.account_code}\nMüvəqqəti şifrə: ${temp}\nİlk girişdə şifrəni dəyişməlisiniz. Hər girişdə e-poçtunuza birdəfəlik kod göndəriləcək.\n\nAccount code: ${user.account_code}\nTemporary password: ${temp} (change it at first sign-in).`,
        temp,
      );
      await this.audit.record(c, {
        companyId: u.companyId,
        branchId: b.branchId ?? null,
        actorUserId: u.id,
        action: 'user.created',
        entityType: 'user',
        entityId: user.id,
        after: { ...b },
      });
      // The temporary password is shown once to the admin so it can be handed over if email is not configured.
      return {
        id: user.id,
        accountCode: user.account_code,
        temporaryPassword: temp,
        emailDelivery: delivery,
      };
    });
  }

  updateUser(u: AuthUser, id: string, b: z.infer<typeof UserUpdate>) {
    if (b.role) this.checkRank(u, b.role);
    return this.db.tx(u, async (c) => {
      const cur = await one(
        c,
        `SELECT us.*, r.code AS role FROM users us JOIN roles r ON r.id = us.role_id WHERE us.id = $1 AND us.deleted_at IS NULL FOR UPDATE OF us`,
        [id],
      );
      if (!cur) throw new NotFoundException();
      this.checkRank(u, cur.role);
      if (id === u.id && (b.status === 'disabled' || (b.role && b.role !== cur.role)))
        throw new BadRequestException('You cannot disable or re-role yourself');
      const role = b.role ?? cur.role;
      const branchId =
        role === 'company_admin' ? null : b.branchId !== undefined ? b.branchId : cur.branch_id;
      if (role !== 'company_admin' && !branchId)
        throw new BadRequestException('Branch roles need a branch');
      await c.query(
        `UPDATE users SET full_name = $2, role_id = $3, branch_id = $4, status = $5, preferred_locale = $6, locked_until = CASE WHEN $5 = 'active' THEN NULL ELSE locked_until END,
                failed_login_count = CASE WHEN $5 = 'active' THEN 0 ELSE failed_login_count END WHERE id = $1`,
        [
          id,
          b.fullName ?? cur.full_name,
          await this.roleId(c, role),
          branchId,
          b.status ?? (cur.status === 'locked' ? 'active' : cur.status),
          b.locale !== undefined ? b.locale : cur.preferred_locale,
        ],
      );
      if (b.status === 'disabled')
        await this.db.platform((p) =>
          p.query(
            `UPDATE user_sessions SET state = 'revoked', revoked_at = now(), revoke_reason = 'disabled' WHERE user_id = $1 AND state IN ('active','otp_pending')`,
            [id],
          ),
        );
      await this.audit.record(c, {
        companyId: u.companyId,
        branchId,
        actorUserId: u.id,
        action: b.status === 'disabled' ? 'user.disabled' : 'user.updated',
        entityType: 'user',
        entityId: id,
        before: { name: cur.full_name, role: cur.role, branch: cur.branch_id, status: cur.status },
        after: b,
      });
      return { ok: true };
    });
  }

  resetPassword(u: AuthUser, id: string) {
    if (this.passwordless) throw new BadRequestException('Passwords are not used: sign-in is by email code');
    return this.db.tx(u, async (c) => {
      const cur = await one(
        c,
        `SELECT us.id, us.email, us.full_name, us.branch_id, r.code AS role FROM users us JOIN roles r ON r.id = us.role_id WHERE us.id = $1 AND us.deleted_at IS NULL`,
        [id],
      );
      if (!cur) throw new NotFoundException();
      this.checkRank(u, cur.role);
      const temp = temporaryPassword();
      await c.query(
        `UPDATE users SET password_hash = $2, must_change_password = true, failed_login_count = 0, locked_until = NULL, status = CASE WHEN status = 'locked' THEN 'active' ELSE status END WHERE id = $1`,
        [id, await hashPassword(temp)],
      );
      await this.db.platform((p) =>
        p.query(
          `UPDATE user_sessions SET state = 'revoked', revoked_at = now(), revoke_reason = 'password_reset' WHERE user_id = $1 AND state IN ('active','otp_pending')`,
          [id],
        ),
      );
      const delivery = await this.mail.send(
        c,
        u.companyId,
        cur.email,
        'Market AI şifrə sıfırlandı / Password reset',
        `Müvəqqəti şifrə: ${temp}\nTemporary password: ${temp}\nİlk girişdə dəyişin / Change it at sign-in.`,
        temp,
      );
      await this.audit.record(c, {
        companyId: u.companyId,
        branchId: cur.branch_id,
        actorUserId: u.id,
        action: 'user.password_reset',
        entityType: 'user',
        entityId: id,
      });
      return { temporaryPassword: temp, emailDelivery: delivery };
    });
  }

  // ---------- branches ----------
  branches(u: AuthUser) {
    return this.db.tx(u, (c) =>
      rows(
        c,
        `SELECT br.*, (SELECT count(*)::int FROM users x WHERE x.branch_id = br.id AND x.deleted_at IS NULL AND x.status <> 'disabled') AS employees,
                (SELECT COALESCE(sum(quantity_on_hand), 0)::int FROM sellable_batches sb WHERE sb.branch_id = br.id) AS units,
                (SELECT count(*)::int FROM sellable_batches sb WHERE sb.branch_id = br.id AND sb.expires_on - (now() AT TIME ZONE 'Asia/Baku')::date <= 5) AS near_expiry,
                (SELECT COALESCE(sum(revenue), 0)::bigint FROM sales_history sh WHERE sh.branch_id = br.id AND sh.sold_on >= (now() AT TIME ZONE 'Asia/Baku')::date - 30) AS revenue_30d
           FROM branches br WHERE br.deleted_at IS NULL ORDER BY br.code`,
      ),
    );
  }

  saveBranch(u: AuthUser, id: string | null, b: z.infer<typeof BranchSchema>) {
    return this.db.tx(u, async (c) => {
      const params = [
        b.code,
        b.name,
        b.address ?? null,
        b.city ?? null,
        b.latitude ?? null,
        b.longitude ?? null,
        b.isPublic ?? true,
        b.status ?? 'active',
      ];
      let row;
      try {
        row = id
          ? await one(
              c,
              `UPDATE branches SET code = $2, name = $3, address = $4, city = $5, latitude = $6, longitude = $7, is_public = $8, status = $9 WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
              [id, ...params],
            )
          : await one(
              c,
              `INSERT INTO branches (company_id, code, name, address, city, latitude, longitude, is_public, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
              [u.companyId, ...params],
            );
      } catch (e: any) {
        if (e.code === '23505') throw new ConflictException('Branch code already exists');
        throw e;
      }
      if (!row) throw new NotFoundException();
      await this.audit.record(c, {
        companyId: u.companyId,
        branchId: row.id,
        actorUserId: u.id,
        action: id ? 'branch.updated' : 'branch.created',
        entityType: 'branch',
        entityId: row.id,
        after: b,
      });
      return { id: row.id };
    });
  }

  // ---------- me & settings ----------
  preferences(u: AuthUser, b: { theme?: string; locale?: string }) {
    return this.db.platform(async (c) => {
      await c.query(
        `UPDATE users SET theme = COALESCE($2, theme), preferred_locale = COALESCE($3, preferred_locale) WHERE id = $1`,
        [u.id, b.theme ?? null, b.locale ?? null],
      );
      return { ok: true };
    });
  }

  settings(u: AuthUser) {
    return this.db.tx(u, async (c) => {
      await c.query(
        `INSERT INTO company_settings (company_id) VALUES ($1) ON CONFLICT DO NOTHING`,
        [u.companyId],
      );
      const s = await one(
        c,
        `SELECT cs.*, co.name AS company_name, co.code AS company_code, co.is_demo FROM company_settings cs JOIN companies co ON co.id = cs.company_id WHERE cs.company_id = $1`,
        [u.companyId],
      );
      const cats = await rows(
        c,
        `SELECT id, name, max_discount_pct::float FROM categories ORDER BY name`,
      );
      return { ...s, categories: cats, smtpConfigured: this.mail.configured };
    });
  }

  saveSettings(u: AuthUser, b: z.infer<typeof SettingsSchema>) {
    return this.db.tx(u, async (c) => {
      const before = await one(c, `SELECT * FROM company_settings WHERE company_id = $1`, [
        u.companyId,
      ]);
      await c.query(
        `INSERT INTO company_settings (company_id, hq_alert_emails, removal_hold_score, removal_hard_pct, removal_hard_value, default_theme, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, now())
         ON CONFLICT (company_id) DO UPDATE SET hq_alert_emails = $2, removal_hold_score = $3, removal_hard_pct = $4, removal_hard_value = $5, default_theme = $6, updated_at = now()`,
        [
          u.companyId,
          b.hqAlertEmails,
          b.removalHoldScore,
          b.removalHardPct,
          b.removalHardValue,
          b.defaultTheme,
        ],
      );
      for (const cat of b.categories ?? [])
        await c.query(`UPDATE categories SET max_discount_pct = $2 WHERE id = $1`, [
          cat.id,
          cat.maxDiscountPct,
        ]);
      await this.audit.record(c, {
        companyId: u.companyId,
        actorUserId: u.id,
        action: 'settings.updated',
        entityType: 'company_settings',
        entityId: u.companyId,
        before,
        after: b,
      });
      return { ok: true };
    });
  }

  testEmail(u: AuthUser) {
    return this.db.tx(u, async (c) => ({
      status: await this.mail.send(
        c,
        u.companyId,
        u.email,
        'Market AI test e-poçtu / test email',
        'SMTP ayarları işləyir. / SMTP settings work.',
      ),
    }));
  }
}

const BranchSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9_-]{1,31}$/),
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().max(300).optional().nullable(),
  city: z.string().trim().max(100).optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  isPublic: z.boolean().optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

const SettingsSchema = z.object({
  hqAlertEmails: z.array(z.string().trim().email()).max(20),
  removalHoldScore: z.number().int().min(1).max(100),
  removalHardPct: z.number().int().min(1).max(100),
  removalHardValue: z.number().int().positive(),
  defaultTheme: z.enum(THEMES),
  categories: z
    .array(z.object({ id: z.string().uuid(), maxDiscountPct: z.number().min(0).max(90) }))
    .optional(),
});

@Controller()
export class OrgController {
  constructor(private readonly svc: OrgService) {}

  @Get('users')
  @RequirePermissions('user.view')
  users(
    @CurrentUser() u: AuthUser,
    @Query() q: { q?: string; branchId?: string; status?: string },
  ) {
    return this.svc.users(u, q);
  }

  @Get('users/:id')
  @RequirePermissions('user.view')
  user(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.userDetail(u, id);
  }

  @Post('users')
  @RequirePermissions('user.manage')
  create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.createUser(u, parse(UserCreate, body));
  }

  @Patch('users/:id')
  @RequirePermissions('user.manage')
  update(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.svc.updateUser(u, id, parse(UserUpdate, body));
  }

  @Post('users/:id/reset-password')
  @HttpCode(200)
  @RequirePermissions('user.manage')
  reset(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.resetPassword(u, id);
  }

  @Get('companies')
  companies(@CurrentUser() u: AuthUser) {
    return this.svc.companies(u);
  }

  @Get('branches')
  branches(@CurrentUser() u: AuthUser) {
    return this.svc.branches(u);
  }

  @Post('branches')
  @RequirePermissions('branch.manage')
  createBranch(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.saveBranch(u, null, parse(BranchSchema, body));
  }

  @Patch('branches/:id')
  @RequirePermissions('branch.manage')
  updateBranch(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.svc.saveBranch(u, id, parse(BranchSchema, body));
  }

  @Patch('me/preferences')
  prefs(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.preferences(
      u,
      parse(
        z.object({
          theme: z.enum(THEMES).optional(),
          locale: z.enum(['az', 'en', 'ru']).optional(),
        }),
        body,
      ),
    );
  }

  @Get('settings')
  @RequirePermissions('notification.manage')
  settings(@CurrentUser() u: AuthUser) {
    return this.svc.settings(u);
  }

  @Put('settings')
  @RequirePermissions('notification.manage', 'ai.configure')
  save(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.svc.saveSettings(u, parse(SettingsSchema, body));
  }

  @Post('settings/test-email')
  @HttpCode(200)
  @RequirePermissions('notification.manage')
  testEmail(@CurrentUser() u: AuthUser) {
    return this.svc.testEmail(u);
  }
}

@Module({ controllers: [OrgController], providers: [OrgService] })
export class OrgModule {}
