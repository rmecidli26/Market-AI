import { fileURLToPath } from 'node:url';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  resolve: {
    alias: {
      '@market-ai/schemas': fileURLToPath(
        new URL('../../packages/schemas/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    include: ['test/**/*.test.ts'],
    // Integration tests share one PostgreSQL server; each file gets its own database.
    fileParallelism: false,
    // A remote server (Neon, RDS) answers each query with network delay; the demo seed sends thousands of them.
    testTimeout: 180_000,
    hookTimeout: 180_000,
  },
});
