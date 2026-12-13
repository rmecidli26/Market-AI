import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { DEFAULT_DEMO_PASSWORD, seedDemo } from '../src/database/seed-demo';
import { MailService } from '../src/notify/mail.service';
import { createTestDb, type TestDb } from './helpers/test-db';

// LOGIN_MODE=password_otp: email + password, then the emailed code. First password set up once by code.
let db: TestDb;
let app: INestApplication;
const outbox: { to: string; subject: string; body: string }[] = [];
let deliver: 'sent' | 'failed' = 'sent';
const fakeMail = {
  configured: true,
  send: async (_c: unknown, _co: unknown, to: string, subject: string, body: string) => {
    outbox.push({ to, subject, body });
    return deliver;
  },
};
const LISTED = 'first.admin@example.com';
/** Direct SQL as the platform (the test pool is not a superuser, so row-level security applies). */
async function asPlatform(sql: string, params: unknown[] = []) {
  const c = await db.pool.connect();
  try {
    await c.query('BEGIN');
    await c.query(`SELECT set_config('app.platform_admin', 'on', true)`);
    const r = await c.query(sql, params);
    await c.query('COMMIT');
    return r;
  } finally {
    c.release();
  }
}
const codeFor = (email: string) => {
  const m = [...outbox].reverse().find((x) => x.to === email);
  return m ? /(\d{6})/.exec(m.subject)![1] : null;
};

beforeAll(async () => {
  db = await createTestDb();
  process.env.DATABASE_URL = db.url;
  process.env.LOGIN_MODE = 'password_otp';
  process.env.ACCESS_EMAILS = `${LISTED} manager NRM`;
  await seedDemo(db.pool);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.register()] })
    .overrideProvider(MailService)
    .useValue(fakeMail)
    .compile();
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['health'] });
  await app.init();
}, 60_000);

afterAll(async () => {
  await app?.close();
  await db?.drop();
  delete process.env.LOGIN_MODE;
  delete process.env.ACCESS_EMAILS;
});

beforeEach(() => {
  deliver = 'sent';
});

describe('email + password + emailed code', () => {
  it('a known email with the wrong password gets no code', async () => {
    const before = outbox.length;
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'tural.mammadov@demo.market-ai.test', password: 'not-the-password-1' })
      .expect(401);
    expect(outbox.length).toBe(before);
  });

  it('the email is matched case-insensitively and still needs the code after the password', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/api/v1/auth/login')
      .send({ identifier: 'Tural.Mammadov@demo.market-ai.test', password: DEFAULT_DEMO_PASSWORD })
      .expect(200);
    await agent.get('/api/v1/auth/me').expect(401);
    await agent.post('/api/v1/auth/otp/verify').send({ code: codeFor('tural.mammadov@demo.market-ai.test') }).expect(200);
    await agent.get('/api/v1/auth/me').expect(200);
  });

  it('a stranger is refused even through the first-password route', async () => {
    const before = outbox.length;
    await request(app.getHttpServer()).post('/api/v1/auth/activate').send({ identifier: 'stranger@gmail.com' }).expect(401);
    expect(outbox.length).toBe(before);
  });

  it('a listed email without a password sets one up once, then needs password + code', async () => {
    const agent = request.agent(app.getHttpServer());
    const r = await agent.post('/api/v1/auth/login').send({ identifier: LISTED, password: 'anything-123' }).expect(409);
    expect(r.body.code).toBe('PASSWORD_NOT_SET');
    await agent.post('/api/v1/auth/activate').send({ identifier: LISTED }).expect(200);
    await agent.post('/api/v1/auth/otp/verify').send({ code: codeFor(LISTED) }).expect(200);
    const me = await agent.get('/api/v1/auth/me').expect(200);
    expect(me.body).toMatchObject({ mustChangePassword: true, passwordSet: false });
    // Nothing else works until the password exists.
    await agent.get('/api/v1/dashboard/summary').expect(403);
    await agent.post('/api/v1/auth/password').send({ next: 'Yeni-sifre-2026' }).expect(200);
    const after = await agent.get('/api/v1/auth/me').expect(200);
    expect(after.body).toMatchObject({ mustChangePassword: false, passwordSet: true });

    // From now on the emailed code alone never opens the account.
    await request(app.getHttpServer()).post('/api/v1/auth/activate').send({ identifier: LISTED }).expect(409);
    await request(app.getHttpServer()).post('/api/v1/auth/login').send({ identifier: LISTED, password: 'wrong-pass-123' }).expect(401);
    const again = request.agent(app.getHttpServer());
    await again.post('/api/v1/auth/login').send({ identifier: LISTED, password: 'Yeni-sifre-2026' }).expect(200);
    await again.post('/api/v1/auth/otp/verify').send({ code: codeFor(LISTED) }).expect(200);
    await again.get('/api/v1/auth/me').expect(200);
  });
  it('forgot password: the code comes first, then a new password without the old one', async () => {
    const email = 'tural.mammadov@demo.market-ai.test';
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/v1/auth/forgot').send({ identifier: email }).expect(200);
    await agent.post('/api/v1/auth/otp/verify').send({ code: codeFor(email) }).expect(200);
    const me = await agent.get('/api/v1/auth/me').expect(200);
    expect(me.body).toMatchObject({ mustChangePassword: true, passwordReset: true });
    await agent.get('/api/v1/dashboard/summary').expect(403);
    await agent.post('/api/v1/auth/password').send({ next: 'Bərpa-sifre-2026' }).expect(200);
    await agent.get('/api/v1/auth/me').expect(200);
    const again = request.agent(app.getHttpServer());
    await again.post('/api/v1/auth/login').send({ identifier: email, password: 'Bərpa-sifre-2026' }).expect(200);
  });

  it('forgot password is refused for a stranger and sends nothing', async () => {
    const before = outbox.length;
    await request(app.getHttpServer()).post('/api/v1/auth/forgot').send({ identifier: 'stranger@gmail.com' }).expect(401);
    expect(outbox.length).toBe(before);
  });
});
