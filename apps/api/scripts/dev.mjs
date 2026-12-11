// Dev runner: compiles with tsc in watch mode (tsc emits the decorator metadata NestJS needs)
// and restarts the API when the output or the root .env changes. Works on Windows, macOS and Linux.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const first = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.build.json'], { cwd: root, stdio: 'inherit' });
if (first.status !== 0) console.error('TypeScript errors above; starting anyway with the last good build.');
spawn(process.execPath, [tsc, '-p', 'tsconfig.build.json', '--watch', '--preserveWatchOutput'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
const envFile = join(root, '..', '..', '.env');
const watch = ['--watch-path=dist', ...(existsSync(envFile) ? [`--watch-path=${envFile}`] : [])];
const api = spawn(process.execPath, [...watch, 'dist/main.js'], { cwd: root, stdio: 'inherit' });
api.on('exit', (code) => process.exit(code ?? 0));
