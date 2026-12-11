import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { findRepoRoot } from '../config/dotenv';

/**
 * The access list file (access-emails.txt in the repository root): emails that may sign in.
 * One email per line, optionally followed by a role and a branch code:
 *
 *   ali@gmail.com                 → company admin
 *   aysel@gmail.com manager NRM   → branch manager of NRM
 *   kamran@gmail.com employee YSL → employee of YSL
 *
 * Lines starting with # are comments. The file is read again whenever it changes, so no restart is
 * needed. People added in the app (Employees page) can sign in too: they are stored in the database.
 */
export type AccessEntry = { email: string; role: 'company_admin' | 'branch_manager' | 'branch_employee'; branchCode: string | null };

const ROLES: Record<string, AccessEntry['role']> = {
  admin: 'company_admin',
  company_admin: 'company_admin',
  manager: 'branch_manager',
  branch_manager: 'branch_manager',
  employee: 'branch_employee',
  branch_employee: 'branch_employee',
};

let cache: { file: string; mtime: number; list: Map<string, AccessEntry> } | null = null;

export function accessFile(): string | null {
  const root = findRepoRoot(process.cwd());
  return root ? path.join(root, process.env.ACCESS_EMAILS_FILE || 'access-emails.txt') : null;
}

export function parseAccessList(text: string): { list: Map<string, AccessEntry>; errors: string[] } {
  const list = new Map<string, AccessEntry>();
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) return;
    const [email, role, branch] = line.split(/[\s,;]+/);
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return void errors.push(`line ${i + 1}: not an email`);
    const r = role ? ROLES[role.toLowerCase()] : 'company_admin';
    if (!r) return void errors.push(`line ${i + 1}: unknown role "${role}" (admin, manager, employee)`);
    if (r !== 'company_admin' && !branch) return void errors.push(`line ${i + 1}: ${role} needs a branch code`);
    list.set(email.toLowerCase(), { email: email.toLowerCase(), role: r, branchCode: r === 'company_admin' ? null : branch!.toUpperCase() });
  });
  return { list, errors };
}

/** The file contents plus ACCESS_EMAILS from the environment (comma separated, for servers without the file). */
export function accessList(): Map<string, AccessEntry> {
  const fromEnv = parseAccessList((process.env.ACCESS_EMAILS ?? '').split(',').join('\n')).list;
  const file = accessFile();
  if (!file || !existsSync(file)) return fromEnv;
  const mtime = statSync(file).mtimeMs;
  if (!cache || cache.file !== file || cache.mtime !== mtime) cache = { file, mtime, list: parseAccessList(readFileSync(file, 'utf8')).list };
  return new Map([...fromEnv, ...cache.list]);
}
