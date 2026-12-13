import { BadRequestException, Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { CurrentUser, Public, type AuthUser } from '../common/auth-user';
import { parse } from '../common/http';
import { loadEnv, loginMode } from '../config/env';
import { AuthService, homeFor, LIMITS, SESSION_COOKIE, type ClientInfo } from './auth.service';

const info = (req: Request): ClientInfo => ({ ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null });

@Controller('auth')
export class AuthController {
  private readonly prod = loadEnv().NODE_ENV === 'production';
  private readonly mode = loginMode(loadEnv());
  constructor(private readonly auth: AuthService) {}

  private setCookie(res: Response, token: string, maxAgeMin: number) {
    res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: this.prod, path: '/', maxAge: maxAgeMin * 60_000 });
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (this.mode === 'open') {
      const o = parse(z.object({ identifier: z.string().min(1).max(200) }), body);
      const r = await this.auth.openLogin(o.identifier, info(req));
      this.setCookie(res, r.token, LIMITS.absoluteHours * 60);
      return { otpRequired: false, home: r.home };
    }
    if (this.mode === 'email_otp') {
      const o = parse(z.object({ identifier: z.string().min(1).max(200) }), body);
      const r = await this.auth.emailLogin(o.identifier, info(req));
      this.setCookie(res, r.token, LIMITS.pendingSessionMinutes);
      return { otpRequired: true, maskedEmail: r.maskedEmail, otpExpiresInSec: r.otpExpiresInSec };
    }
    const b = parse(z.object({ identifier: z.string().min(1).max(200), password: z.string().min(1).max(200) }), body);
    const r = await this.auth.login(b.identifier, b.password, info(req));
    this.setCookie(res, r.token, LIMITS.pendingSessionMinutes);
    return { otpRequired: true, maskedEmail: r.maskedEmail, otpExpiresInSec: r.otpExpiresInSec };
  }

  /**
   * Password mode, first sign-in of an allowed account that has no password yet: emails a code; after it is
   * verified the user must create a password before anything else (AuthGuard). Refused once a password exists.
   */
  @Public()
  @Post('activate')
  @HttpCode(200)
  async activate(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (this.mode !== 'password_otp') throw new BadRequestException('Only used when sign-in is by password and code');
    const o = parse(z.object({ identifier: z.string().min(1).max(200) }), body);
    const r = await this.auth.emailLogin(o.identifier, info(req), { activation: true });
    this.setCookie(res, r.token, LIMITS.pendingSessionMinutes);
    return { otpRequired: true, maskedEmail: r.maskedEmail, otpExpiresInSec: r.otpExpiresInSec };
  }

  /** Forgot password: emails a code first (no password needed); after it is verified the user must set a new password. */
  @Public()
  @Post('forgot')
  @HttpCode(200)
  async forgot(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (this.mode !== 'password_otp') throw new BadRequestException('Only used when sign-in is by password and code');
    const o = parse(z.object({ identifier: z.string().min(1).max(200) }), body);
    const r = await this.auth.emailLogin(o.identifier, info(req), { reset: true });
    this.setCookie(res, r.token, LIMITS.pendingSessionMinutes);
    return { otpRequired: true, maskedEmail: r.maskedEmail, otpExpiresInSec: r.otpExpiresInSec };
  }

  /** Tells the login page which fields to show. */
  @Public()
  @Get('config')
  config() {
    return { openLogin: this.mode === 'open', mode: this.mode };
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(200)
  async verify(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const b = parse(z.object({ code: z.string().trim().max(12) }), body);
    const r = await this.auth.verifyOtp(req.cookies?.[SESSION_COOKIE] ?? '', b.code, info(req));
    this.setCookie(res, r.token, LIMITS.absoluteHours * 60);
    return { ok: true, home: r.home };
  }

  @Public()
  @Post('otp/resend')
  @HttpCode(200)
  resend(@Req() req: Request) {
    return this.auth.resendOtp(req.cookies?.[SESSION_COOKIE] ?? '', info(req));
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const t = req.cookies?.[SESSION_COOKIE];
    if (t) await this.auth.logout(t, info(req));
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  }

  @Get('me')
  me(@CurrentUser() u: AuthUser) {
    return {
      id: u.id, accountCode: u.accountCode, fullName: u.fullName, email: u.email, companyId: u.companyId,
      branchId: u.branchId, role: u.role, scope: u.scope, permissions: [...u.permissions].sort(),
      theme: u.theme, locale: u.locale, home: homeFor(u.role), mustChangePassword: u.mustChangePassword, passwordSet: u.passwordSet, passwordReset: u.passwordReset,
      companyName: u.companyName, branchName: u.branchName,
    };
  }

  @Post('password')
  @HttpCode(200)
  async password(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    if (this.mode !== 'password_otp') throw new BadRequestException('Passwords are not used: sign-in is by email code');
    const b = parse(z.object({ current: z.string().max(200).default(''), next: z.string().min(1).max(200) }), body);
    await this.auth.changePassword(u, b.current, b.next);
    return { ok: true };
  }
}
