// `pnpm demo`: starts the console in offline demo mode (no API, no database) on http://localhost:3000.
// Works on Windows, macOS and Linux.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const next = createRequire(join(root, 'package.json')).resolve('next/dist/bin/next');
console.log('\n  Market AI, bazasız demo rejimi: http://localhost:3000/az/dashboard\n');
const p = spawn(process.execPath, [next, 'dev', '--port', '3000'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, NEXT_PUBLIC_OFFLINE_DEMO: '1' },
});
p.on('exit', (code) => process.exit(code ?? 0));
