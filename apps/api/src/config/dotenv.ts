import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

/**
 * Finds the repository root (the folder with pnpm-workspace.yaml) by walking up from `start`.
 * Works whether a command runs from the root or from apps/api, on Windows and Unix.
 */
export function findRepoRoot(start = process.cwd()): string | undefined {
  let dir = path.resolve(start);
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/**
 * Loads the root .env file into `target` without overriding variables that are already set,
 * so real environment variables (CI, production, a PowerShell $env:...) always win.
 * Returns the path that was loaded, or undefined if there is no .env file.
 */
export function loadDotEnv(
  target: NodeJS.ProcessEnv = process.env,
  start = process.cwd(),
): string | undefined {
  const root = findRepoRoot(start);
  if (!root) return undefined;
  const file = path.join(root, '.env');
  if (!existsSync(file)) return undefined;
  const values = parseEnv(readFileSync(file, 'utf8'));
  for (const [key, value] of Object.entries(values)) {
    if (target[key] === undefined && value !== undefined) target[key] = value;
  }
  return file;
}
