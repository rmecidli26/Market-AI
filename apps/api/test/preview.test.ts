import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AppModule, previewEnabled } from '../src/app.module';
import { loadEnv } from '../src/config/env';
import { seedDemo } from '../src/database/seed-demo';
import { withTenant } from '../src/database/tenant';
import { createTestDb, type TestDb } from './helpers/test-db';

let db: TestDb;
let app: INestApplication | undefined;

async function start(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.register()] }).compile();
  const a = moduleRef.createNestApplication();
  a.setGlobalPrefix('api/v1', { exclude: ['health'] });
  await a.init();
  return a;
}

beforeAll(async () => {
  db = await createTestDb();
  process.env.DATABASE_URL = db.url;
});

afterEach(async () => {
  await app?.close();
  app = undefined;
  delete process.env.PREVIEW_API_ENABLED;
});

afterAll(async () => {
  await db?.drop();
});

describe('preview API', () => {
  it('is off when explicitly disabled', async () => {
    process.env.PREVIEW_API_ENABLED = 'false';
    app = await start();
    await request(app.getHttpServer()).get('/api/v1/preview/overview').expect(404);
  });

  it('defaults to on in development and off in test', () => {
    expect(previewEnabled(loadEnv({ DATABASE_URL: db.url, NODE_ENV: 'development' }))).toBe(true);
    expect(previewEnabled(loadEnv({ DATABASE_URL: db.url, NODE_ENV: 'test' }))).toBe(false);
  });

  it('accepts the flag with spaces, capitals, 1 or yes', () => {
    for (const v of [' true ', 'TRUE', 'True', '1', 'yes']) {
      expect(
        previewEnabled(loadEnv({ DATABASE_URL: db.url, NODE_ENV: 'test', PREVIEW_API_ENABLED: v })),
      ).toBe(true);
    }
  });

  it('is never enabled in production, even with the flag', () => {
    const env = { ...process.env, NODE_ENV: 'production', PREVIEW_API_ENABLED: 'true' };
    expect(previewEnabled(loadEnv(env))).toBe(false);
  });

  it('returns 404 with a hint when there is no demo company', async () => {
    process.env.PREVIEW_API_ENABLED = 'true';
    app = await start();
    const res = await request(app.getHttpServer()).get('/api/v1/preview/overview').expect(404);
    expect(res.body.message).toMatch(/db:seed:demo/);
  });

  it('shows only the demo company, never a real tenant', async () => {
    await withTenant(db.pool, { platformAdmin: true }, (c) =>
      c.query(`INSERT INTO companies (code, name) VALUES ('REAL', 'Real Market')`),
    );
    await seedDemo(db.pool);
    process.env.PREVIEW_API_ENABLED = 'true';
    app = await start();
    const res = await request(app.getHttpServer()).get('/api/v1/preview/overview').expect(200);
    expect(res.body.company.code).toBe('DEMO');
    expect(res.body.branches).toHaveLength(3);
    expect(res.body.users).toHaveLength(6);
    // Demo employees have realistic names, but every one of them uses the reserved demo e-mail domain.
    expect(res.body.users.every((u: { email: string }) => u.email.endsWith('@demo.market-ai.test'))).toBe(true);
    expect(res.body.roles.map((r: { code: string }) => r.code)).not.toContain('super_admin');
    expect(JSON.stringify(res.body)).not.toContain('Real Market');
  });
});
