import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { createTestDb, type TestDb } from './helpers/test-db';

let db: TestDb;
let app: INestApplication;

beforeAll(async () => {
  db = await createTestDb();
  process.env.DATABASE_URL = db.url;
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.register()] }).compile();
  app = moduleRef.createNestApplication();
  await app.init();
});

afterAll(async () => {
  await app?.close();
  await db?.drop();
});

describe('GET /health', () => {
  it('reports the database as up with all migrations applied', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'up' });
    expect(res.body.migrations).toBeGreaterThanOrEqual(11);
  });
});
