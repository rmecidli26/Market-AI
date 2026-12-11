# Market AI

## Bazasız tez baxış (offline demo)

PostgreSQL və API olmadan saytı demo məlumatla açmaq üçün:

```bash
pnpm install
pnpm demo
```

Sonra brauzerdə http://localhost:3000 açın. Giriş tələb olunmur. Məlumat nümunədir
(`apps/console/src/lib/demo-data.json`), dəyişikliklər saxlanmır. Tam sistem üçün aşağıdakı quraşdırmaya baxın.


Intelligent retail optimisation and smart discount management for supermarket chains: batch-level
expiry tracking (FEFO), explainable AI discount proposals, group campaigns, stock transfers between
branches, suspicious stock-removal detection with HQ approval, and a Security Center with a tamper-evident
audit log. Interface in Azerbaijani (primary), English and Russian. Currency AZN.

Market AI works next to a chain's existing ERP and POS; it does not replace them.

## Quick start (Windows, PostgreSQL with pgAdmin, no Docker)

Full steps: [docs/local-setup-windows.md](docs/local-setup-windows.md). In short:

```powershell
# 1. pgAdmin: run the two statements in infra/postgres/manual-setup.sql, one at a time
Copy-Item .env.example .env      # 2. set DATABASE_URL / DATABASE_ADMIN_URL passwords
pnpm install                     # 3.
pnpm db:migrate                  # 4. creates all tables
pnpm db:seed:demo                # 5. DEMO company: 5 branches, 234 products with real Baku shelf prices (Araz + Bravo on Wolt), 90 days of sales + price history (docs/real-data.md)
pnpm dev                         # 6. API on :4000, website on :3000
```

Open http://localhost:3000/az/login.

### Demo accounts (password `MarketDemo2026`, or `DEMO_PASSWORD` from .env)

| Email                              | Role                        |
| ---------------------------------- | --------------------------- |
| leyla.hasanova@demo.market-ai.test | Company Admin               |
| elvin.babayev@demo.market-ai.test  | Company Admin (HQ approver) |
| rashad.guliyev@demo.market-ai.test | Branch Manager, Nərimanov   |
| nigar.aliyeva@demo.market-ai.test  | Branch Employee, Nərimanov  |
| tural.mammadov@demo.market-ai.test | Branch Manager, Yasamal     |
| ayten.kerimova@demo.market-ai.test | Branch Employee, Sumqayıt   |

Every login asks for a 6-digit email code. Until SMTP is configured in `.env`, the code is **printed in
the API console** (the `pnpm dev` window), not emailed.

Customer page (no login): http://localhost:3000/az/deals

## What is included

| Area                                                                                        | State                                   |
| ------------------------------------------------------------------------------------------- | --------------------------------------- |
| Login with password + email OTP, sessions, lockout, forced password change                  | Working, tested                         |
| Roles and permissions enforced on the server; branch scoping; PostgreSQL row-level security | Working, tested                         |
| Products with full card (barcode, SKU, brand, category, unit, prices), barcode lookup       | Working                                 |
| Batches with expiry, FEFO, receipts, movements, reversal, blocking; expired never sold      | Working, tested                         |
| Suspicious removal detection, hold, HQ approval, alerts, email                              | Working, tested                         |
| AI discounts: forecast + fuzzy logic + profit optimiser, explanation, approval              | Working, tested                         |
| Group campaigns (each batch its own discount), stock transfers with receiving check         | Working                                 |
| Security Center: alerts, audit log with hash-chain verification, logins, sessions           | Working, tested                         |
| Dashboard, analytics, expiry board, tasks, notifications                                    | Working                                 |
| Excel / CSV / SQL import with preview, templates, Excel export                              | Working, tested                         |
| Employees and branches management, company settings, 10 themes, AZ / EN / RU                | Working                                 |
| Public customer deals page                                                                  | Working                                 |
| Email delivery                                                                              | Needs SMTP in `.env`                    |
| ERP / POS / SAP connectors, online ordering, payment, maps                                  | Not connected                           |
| Super Admin screen for managing several companies                                           | Not built (API supports platform admin) |

## Layout

```
apps/api            NestJS API (TypeScript), AI engine in src/ai
apps/api/migrations Plain SQL migrations, applied in order
apps/console        Next.js: operations console + public customer page
packages/schemas    Shared constants and validation schemas
infra/postgres      Manual database setup for pgAdmin
docs/               Architecture, schema, API, AI engine, security, deployment, design mockups
```

## Tests

```powershell
pnpm test    # needs DATABASE_ADMIN_URL in .env; creates and drops throwaway databases
```

## Documentation

[Architecture](docs/architecture.md) · [Database schema](docs/database-schema.md) ·
[API reference](docs/api-reference.md) · [AI engine](docs/ai-engine.md) · [Security](docs/security.md) ·
[Deployment](docs/deployment.md) · [Windows setup](docs/local-setup-windows.md)
