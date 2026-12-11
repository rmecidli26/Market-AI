import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findRepoRoot, loadDotEnv } from '../src/config/dotenv';

function fakeRepo(envText?: string): { root: string; api: string } {
  const root = mkdtempSync(path.join(tmpdir(), 'market-ai-env-'));
  writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages: []\n');
  if (envText !== undefined) writeFileSync(path.join(root, '.env'), envText);
  const api = path.join(root, 'apps', 'api');
  mkdirSync(api, { recursive: true });
  return { root, api };
}

describe('loadDotEnv', () => {
  it('finds the root .env when run from apps/api', () => {
    const { root, api } = fakeRepo('DATABASE_URL=postgres://u:p@localhost:5432/db\n');
    const env: NodeJS.ProcessEnv = {};
    expect(findRepoRoot(api)).toBe(root);
    expect(loadDotEnv(env, api)).toBe(path.join(root, '.env'));
    expect(env.DATABASE_URL).toBe('postgres://u:p@localhost:5432/db');
  });

  it('never overrides variables already set in the shell', () => {
    const { api } = fakeRepo('DATABASE_URL=from-file\nAPI_PORT=4000\n');
    const env: NodeJS.ProcessEnv = { DATABASE_URL: 'from-shell' };
    loadDotEnv(env, api);
    expect(env.DATABASE_URL).toBe('from-shell');
    expect(env.API_PORT).toBe('4000');
  });

  it('handles Windows line endings and comments', () => {
    const { api } = fakeRepo('# comment\r\nLOG_LEVEL=debug\r\n');
    const env: NodeJS.ProcessEnv = {};
    loadDotEnv(env, api);
    expect(env.LOG_LEVEL).toBe('debug');
  });

  it('does nothing when there is no .env file', () => {
    const { api } = fakeRepo();
    const env: NodeJS.ProcessEnv = {};
    expect(loadDotEnv(env, api)).toBeUndefined();
    expect(env).toEqual({});
  });
});
