# Deployment

Not production-ready yet. Current state:

- **Local development**: your own PostgreSQL 16/17 ([local-setup-windows.md](local-setup-windows.md)),
  or `docker compose up -d` (PostgreSQL and Mailpit). `pnpm dev` runs API and console.
- **Production build**: `pnpm build`, then `node apps/api/dist/main.js` and `pnpm --filter @market-ai/console start`.
  Set `NODE_ENV=production`, a long random `APP_SECRET`, real SMTP, and `PREVIEW_API_ENABLED=false`.
- **CI**: GitHub Actions runs type checks and the integration tests against a PostgreSQL service.

## Environment variables

| Name                 | Used by             | Notes                                   |
| -------------------- | ------------------- | --------------------------------------- |
| `NODE_ENV`           | API                 | `development`, `test` or `production`   |
| `API_PORT`           | API                 | Default 4000                            |
| `DATABASE_URL`       | API, migrator, seed | Must be a non-superuser role            |
| `DATABASE_ADMIN_URL` | Tests only          | Role that can create and drop databases |
| `APP_SECRET`         | API                 | Required in production, 16+ chars       |
| `SMTP_*`             | API                 | Email; empty host = print to console    |
| `API_INTERNAL_URL`   | Console             | Where `/api` is proxied                 |
| `DEMO_PASSWORD`      | Demo seed           | Default `MarketDemo2026`                |
| `LOG_LEVEL`          | API                 | `debug`, `info`, `warn`, `error`        |

## Planned (Phase 13)

Container images per app, a managed PostgreSQL with point-in-time recovery, secrets in a secret
manager, separate migration and runtime database roles, TLS everywhere, monitoring with OpenTelemetry,
Prometheus and Sentry, and documented backup and restore runbooks. Hosting region is still to be
decided.
