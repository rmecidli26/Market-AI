import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { seedDemo } from '../src/database/seed-demo';
import { MailService } from '../src/notify/mail.service';
import { createTestDb, type TestDb } from './helpers/test-db';

// LOGIN_MODE=email_otp: email + emailed one-time code, no password, only allowed emails.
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
const LISTED = 'new.manager@example.com';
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
  process.env.LOGIN_MODE = 'email_otp';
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

describe('email + one-time code sign-in', () => {
  it('tells the login page to ask only for the email', async () => {
    const r = await request(app.getHttpServer()).get('/api/v1/auth/config').expect(200);
    expect(r.body).toMatchObject({ mode: 'email_otp', openLogin: false });
  });

  it('an employee in the database signs in with the code sent to their email, without a password', async () => {
    const email = 'nigar.aliyeva@demo.market-ai.test';
    const agent = request.agent(app.getHttpServer());
    const r = await agent.post('/api/v1/auth/login').send({ identifier: email }).expect(200);
    expect(r.body.otpRequired).toBe(true);
    expect(r.body.maskedEmail).toMatch(/^ni\*+@demo\.market-ai\.test$/);
    await agent.get('/api/v1/auth/me').expect(401); // pending until the code is entered
    await agent.post('/api/v1/auth/otp/verify').send({ code: codeFor(email) }).expect(200);
    const me = await agent.get('/api/v1/auth/me').expect(200);
    expect(me.body.role).toBe('branch_employee');
  });

  it('the account code also works, and the code goes to the stored email', async () => {
    const before = outbox.length;
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/v1/auth/login').send({ identifier: 'MA-100005' }).expect(200);
    expect(outbox.length).toBe(before + 1);
    expect(outbox.at(-1)!.to).toMatch(/@demo\.market-ai\.test$/);
  });

  it('an email from access-emails / ACCESS_EMAILS gets an account with the listed role and branch', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/v1/auth/login').send({ identifier: 'New.Manager@Example.com' }).expect(200);
    await agent.post('/api/v1/auth/otp/verify').send({ code: codeFor(LISTED) }).expect(200);
    const me = await agent.get('/api/v1/auth/me').expect(200);
    expect(me.body).toMatchObject({ email: LISTED, role: 'branch_manager' });
  });

  it('refuses any other email: no code is sent and the attempt is logged', async () => {
    const before = outbox.length;
    const stranger = 'stranger@gmail.com';
    const r = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ identifier: stranger }).expect(401);
    expect(r.body.message).toMatch(/icazəsi yoxdur/);
    expect(outbox.length).toBe(before);
    const logged = await asPlatform(`SELECT event FROM login_events WHERE identifier = $1`, [stranger]);
    expect(logged.rows.map((x) => x.event)).toEqual(['unknown_account']);
    const users = await asPlatform(`SELECT 1 FROM users WHERE lower(email) = $1`, [stranger]);
    expect(users.rowCount).toBe(0);
  });

  it('refuses disabled employees', async () => {
    const email = 'ayten.kerimova@demo.market-ai.test';
    await asPlatform(`UPDATE users SET status = 'disabled' WHERE email = $1`, [email]);
    const before = outbox.length;
    await request(app.getHttpServer()).post('/api/v1/auth/login').send({ identifier: email }).expect(401);
    expect(outbox.length).toBe(before);
  });

  it('a wrong code fails and the right one is single use', async () => {
    const email = 'tural.mammadov@demo.market-ai.test';
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/v1/auth/login').send({ identifier: email }).expect(200);
    const code = codeFor(email)!;
    const wrong = code === '000000' ? '111111' : '000000';
    await agent.post('/api/v1/auth/otp/verify').send({ code: wrong }).expect(400);
    await agent.post('/api/v1/auth/otp/verify').send({ code }).expect(200);
    await agent.post('/api/v1/auth/otp/verify').send({ code }).expect((res) => expect(res.status).toBeGreaterThanOrEqual(400));
  });

  it('does not say "code sent" when the email could not be delivered', async () => {
    deliver = 'failed';
    const r = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'rashad.guliyev@demo.market-ai.test' })
      .expect(503);
    expect(r.body.message).toMatch(/could not be sent/);
  });

  it('a temporary-password flag from password mode does not block anyone (there are no passwords)', async () => {
    const email = 'elvin.babayev@demo.market-ai.test';
    await asPlatform(`UPDATE users SET must_change_password = true WHERE email = $1`, [email]);
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/v1/auth/login').send({ identifier: email }).expect(200);
    await agent.post('/api/v1/auth/otp/verify').send({ code: codeFor(email) }).expect(200);
    const me = await agent.get('/api/v1/auth/me').expect(200);
    expect(me.body.mustChangePassword).toBe(false);
    await agent.get('/api/v1/notifications').expect(200);
    await agent.post('/api/v1/auth/password').send({ current: 'x', next: 'y' }).expect(400);
  });
});
