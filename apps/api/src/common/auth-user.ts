import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';

export interface AuthUser {
  id: string;
  sessionId: string;
  accountCode: string;
  fullName: string;
  email: string;
  companyId: string | null;
  branchId: string | null;
  role: string;
  scope: 'platform' | 'company' | 'branch';
  permissions: Set<string>;
  theme: string;
  locale: string | null;
  mustChangePassword: boolean;
  /** False until the user has chosen a password (first sign-in through the emailed code). */
  passwordSet: boolean;
  /** True when this session was opened through "forgot password": a new password needs no old one. */
  passwordReset: boolean;
  /** True for GET requests: they hide boycotted products. Writes always see everything. */
  readOnly?: boolean;
  companyName: string | null;
  branchName: string | null;
}

export const PUBLIC_KEY = 'market-ai:public';
export const PERMISSIONS_KEY = 'market-ai:permissions';

/** Endpoint needs no session (login, health, public customer pages). */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/** Every listed permission is required. Checked by the global AuthGuard on the server. */
export const RequirePermissions = (...permissions: string[]) => SetMetadata(PERMISSIONS_KEY, permissions);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});

export function isBranchScoped(u: AuthUser): boolean {
  return u.scope === 'branch';
}
