import 'reflect-metadata';
import { ConsoleLogger, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import { json } from 'express';
import { AppModule, previewEnabled } from './app.module';
import { loadEnv, loadedEnvFile } from './config/env';
import { loginKey, rateLimit, requireJson, securityHeaders } from './security/hardening';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.create(AppModule.register(), {
    bodyParser: false,
    logger: new ConsoleLogger({
      json: env.NODE_ENV === 'production',
      logLevels: [env.LOG_LEVEL === 'debug' ? 'debug' : 'log', 'warn', 'error'],
    }),
  });
  app.enableShutdownHooks();
  const trust = /^\d+$/.test(env.TRUST_PROXY) ? Number(env.TRUST_PROXY) : env.TRUST_PROXY;
  const express = app.getHttpAdapter().getInstance();
  express.set('trust proxy', trust); // req.ip = real visitor IP behind Render/Vercel, used by the rate limits
  express.disable('x-powered-by');
  const prod = env.NODE_ENV === 'production';
  app.use(securityHeaders(prod));
  app.use(requireJson());
  app.use(cookieParser());
  // Body size: big only where files travel inside JSON, small everywhere else.
  app.use('/api/v1/import', json({ limit: '30mb' })); // Excel/CSV as base64
  app.use('/api/v1/catalog', json({ limit: '8mb' })); // product photos
  app.use(json({ limit: '1mb' }));
  // Rate limits per visitor IP (and per email for sign-in).
  app.use('/api/v1/auth/login', rateLimit({ name: 'login-ip', windowMs: 15 * 60_000, max: 30 }));
  app.use('/api/v1/auth/login', rateLimit({ name: 'login-email', windowMs: 15 * 60_000, max: 8, key: loginKey }));
  app.use('/api/v1/auth/otp', rateLimit({ name: 'otp', windowMs: 15 * 60_000, max: 20 }));
  app.use('/api/v1/import', rateLimit({ name: 'import', windowMs: 60_000, max: 30 }));
  app.use('/api/v1', rateLimit({ name: 'api', windowMs: 60_000, max: 1200 }));
  app.enableCors({ origin: env.CONSOLE_ORIGIN, credentials: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health'] });
  await app.listen(env.API_PORT, '0.0.0.0');
  const log = new Logger('Startup');
  log.log(`Environment file: ${loadedEnvFile ?? 'none found (using shell variables only)'}`);
  log.log(`NODE_ENV=${env.NODE_ENV}, API on http://localhost:${env.API_PORT}`);
  if (env.OPEN_LOGIN) log.warn('OPEN_LOGIN=true: allowed emails (Employees page + access-emails.txt) sign in without password or code.');
  if (env.DEMO_SHOW_OTP_IN_LOGS)
    log.warn('DEMO_SHOW_OTP_IN_LOGS=true: login codes are printed in this log. Demo use only.');
  log.log(
    previewEnabled(env)
      ? 'Demo preview ON: GET /api/v1/preview/overview'
      : 'Demo preview OFF (set PREVIEW_API_ENABLED=true in .env and restart)',
  );
}

void bootstrap();
