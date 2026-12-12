import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { DEFAULT_DEMO_PASSWORD, seedDemo } from '../src/database/seed-demo';
import { withTenant } from '../src/database/tenant';
import { MailService } from '../src/notify/mail.service';
import { createTestDb, type TestDb } from './helpers/test-db';

let db: TestDb;
let app: INestApplication;
const outbox: { to: string; subject: string; body: string }[] = [];
const fakeMail = {
  configured: true,
  send: async (_c: unknown, _co: unknown, to: string, subject: string, body: string) => {
    outbox.push({ to, subject, body });
    return 'sent';
  },
};

type Agent = ReturnType<typeof request.agent>;

const agents = new Map<string, Agent>();
async function signIn(email: string): Promise<Agent> {
  if (agents.has(email)) return agents.get(email)!;
  const agent = request.agent(app.getHttpServer());
  await agent.post('/api/v1/auth/login').send({ identifier: email, password: DEFAULT_DEMO_PASSWORD }).expect(200);
  const mail = [...outbox].reverse().find((m) => m.to === email)!;
  const code = /(\d{6})/.exec(mail.subject)![1];
  await agent.post('/api/v1/auth/otp/verify').send({ code }).expect(200);
  agents.set(email, agent);
  return agent;
}

beforeAll(async () => {
  db = await createTestDb();
  process.env.DATABASE_URL = db.url;
  process.env.OPEN_LOGIN = 'false'; // these tests cover the password + OTP flow
  process.env.LOGIN_MODE = 'password_otp';
  await seedDemo(db.pool);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.register()] }).overrideProvider(MailService).useValue(fakeMail).compile();
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['health'] });
  await app.init();
}, 60_000);

afterAll(async () => {
  await app?.close();
  await db?.drop();
});

describe('sign-in with email OTP', () => {
  it('needs the password and then the emailed code; the pending session cannot use the API', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/v1/auth/login').send({ identifier: 'tural.mammadov@demo.market-ai.test', password: 'wrong-password-1' }).expect(401);
    const r = await agent.post('/api/v1/auth/login').send({ identifier: 'tural.mammadov@demo.market-ai.test', password: DEFAULT_DEMO_PASSWORD }).expect(200);
    expect(r.body.otpRequired).toBe(true);
    await agent.get('/api/v1/auth/me').expect(401);
    await agent.post('/api/v1/auth/otp/verify').send({ code: '000000' }).expect((res) => expect([400, 401]).toContain(res.status));
    const code = /(\d{6})/.exec(outbox.at(-1)!.subject)![1];
    await agent.post('/api/v1/auth/otp/verify').send({ code }).expect(200);
    const me = await agent.get('/api/v1/auth/me').expect(200);
    expect(me.body.role).toBe('branch_manager');
    // the code is single use
    await agent.post('/api/v1/auth/otp/verify').send({ code }).expect((res) => expect(res.status).toBeGreaterThanOrEqual(400));
  });

  it('accepts the account code as identifier', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/v1/auth/login').send({ identifier: 'MA-100005', password: DEFAULT_DEMO_PASSWORD }).expect(200);
  });
});

describe('roles are enforced on the server', () => {
  it('an employee cannot see employees, settings or the audit log, and only sees their branch', async () => {
    const emp = await signIn('nigar.aliyeva@demo.market-ai.test');
    await emp.get('/api/v1/users').expect(403);
    await emp.get('/api/v1/settings').expect(403);
    await emp.get('/api/v1/security/audit').expect(403);
    const batches = (await emp.get('/api/v1/inventory/batches').expect(200)).body;
    expect(new Set(batches.map((b: any) => b.branch_code))).toEqual(new Set(['NRM']));
  });
});

describe('suspicious stock removal', () => {
  it('holds a large removal for HQ, alerts, and nobody approves their own request', async () => {
    const emp = await signIn('nigar.aliyeva@demo.market-ai.test');
    const batch = (await emp.get('/api/v1/inventory/batches').expect(200)).body.sort((a: any, b: any) => b.quantity_on_hand - a.quantity_on_hand)[0];
    const r = await emp.post('/api/v1/inventory/movements').send({ batchId: batch.id, type: 'removal', quantity: Math.ceil(batch.quantity_on_hand * 0.8) }).expect(201);
    expect(r.body.status).toBe('held');
    const after = (await emp.get(`/api/v1/inventory/batches?q=${encodeURIComponent(batch.lot_number)}`).expect(200)).body[0];
    expect(after.quantity_on_hand).toBe(batch.quantity_on_hand);

    const hq = await signIn('leyla.hasanova@demo.market-ai.test');
    const alerts = (await hq.get('/api/v1/security/alerts?state=open').expect(200)).body;
    expect(alerts.some((a: any) => a.kind === 'suspicious_stock_removal')).toBe(true);
    await emp.post(`/api/v1/approvals/${r.body.approvalId}/decision`).send({ decision: 'approved' }).expect(403);
    await hq.post(`/api/v1/approvals/${r.body.approvalId}/decision`).send({ decision: 'approved' }).expect(200);
    const applied = (await emp.get(`/api/v1/inventory/batches?q=${encodeURIComponent(batch.lot_number)}`).expect(200)).body[0];
    expect(applied.quantity_on_hand).toBe(batch.quantity_on_hand - Math.ceil(batch.quantity_on_hand * 0.8));
    const chain = (await hq.get('/api/v1/security/audit/verify').expect(200)).body;
    expect(chain.ok).toBe(true);
  });
});

describe('expired stock is never sold or shown', () => {
  it('expiry job blocks the batch and the public page never lists it', async () => {
    const hq = await signIn('leyla.hasanova@demo.market-ai.test');
    await hq.post('/api/v1/ai/run').send({}).expect(200);
    const proposals = (await hq.get('/api/v1/ai/proposals?status=proposed').expect(200)).body;
    expect(proposals.length).toBeGreaterThan(0);
    for (const p of proposals.slice(0, 3)) await hq.post(`/api/v1/ai/proposals/${p.id}/decision`).send({ decision: 'approved' }).expect(200);
    let deals = (await request(app.getHttpServer()).get('/api/v1/public/stores/DEMO/deals').expect(200)).body.deals;
    expect(deals.length).toBeGreaterThan(0);
    const target = deals[0];
    // Move one approved batch past its expiry date, as if days went by.
    await withTenant(db.pool, { platformAdmin: true }, (c) => c.query(`UPDATE product_batches SET expires_on = (now() AT TIME ZONE 'Asia/Baku')::date - 1, manufactured_on = NULL WHERE id = $1`, [target.id]));
    deals = (await request(app.getHttpServer()).get('/api/v1/public/stores/DEMO/deals').expect(200)).body.deals;
    expect(deals.find((d: any) => d.id === target.id)).toBeUndefined();
  });
});

describe('tenant isolation', () => {
  it('a second company sees none of the demo data', async () => {
    const other = await withTenant(db.pool, { platformAdmin: true }, async (c) => (await c.query(`INSERT INTO companies (code, name) VALUES ('OTHER', 'Other') RETURNING id`)).rows[0].id);
    const n = await withTenant(db.pool, { companyId: other }, async (c) => (await c.query(`SELECT count(*)::int AS n FROM product_batches`)).rows[0].n);
    expect(n).toBe(0);
  });
});
