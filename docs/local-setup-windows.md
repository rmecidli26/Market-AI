# Local setup on Windows without Docker

Use this if you run your own PostgreSQL (16 or 17) installed with pgAdmin, instead of `docker compose`.
Only PostgreSQL is needed (no Redis, no Docker).

## 1. Requirements

- Node.js 22 or newer: `node -v`
- pnpm 10: `npm install -g pnpm`
- PostgreSQL 16 or 17 running on `localhost:5432`

## 2. Create the role and database

Open pgAdmin, connect as `postgres`, open the Query Tool on the `postgres` database and run the two
statements in `infra/postgres/manual-setup.sql` **one at a time** (select the statement, press Execute).
`CREATE DATABASE` fails with "cannot run inside a transaction block" if you run both together.

Choose your own password instead of `change-me`.

## 3. Create `.env` in the repository root

In PowerShell, from the `market-ai` folder:

```powershell
Copy-Item .env.example .env
notepad .env
```

Set at least:

```
DATABASE_URL=postgres://market_ai_app:YOUR_APP_PASSWORD@localhost:5432/market_ai
DATABASE_ADMIN_URL=postgres://postgres:YOUR_POSTGRES_PASSWORD@localhost:5432/postgres
```

The `.env` file is read automatically from the repository root, whether you run commands from the root
or from `apps/api`. Variables already set in your shell (for example `$env:DATABASE_URL`) take priority.
If a password contains special characters such as `@`, `:` or `/`, URL-encode them (`@` becomes `%40`).

## 4. Install, migrate, run

```powershell
pnpm install
pnpm db:migrate
pnpm db:seed:demo
pnpm dev
```

`pnpm dev` starts the API (port 4000) and the console website (port 3000) together.

- Website: http://localhost:3000 (opens in Azerbaijani; AZ / EN / RU switch top right)
- API health: http://localhost:4000/health

Expected health answer:
`{"status":"ok","database":"up","migrations":12}`

Sign in at http://localhost:3000/az/login with a demo account from the README (password
`MarketDemo2026`). The 6-digit login code appears in the `pnpm dev` window, in a line from the API
that contains the email text, until you fill in the `SMTP_*` lines in `.env`. At most 3 codes per
15 minutes are sent for one user.

To send real email, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` in `.env`,
restart `pnpm dev`, then use Settings → "Test email".

### Updating from an earlier zip

Unzip over a fresh folder, copy your old `.env` into it, then run `pnpm install`, `pnpm db:migrate`
and `pnpm db:seed:demo` again (the seed is safe to repeat).

## 5. Tests

```powershell
pnpm test
```

Tests create and drop throwaway databases named `market_ai_test_...` using `DATABASE_ADMIN_URL`,
and a role named `market_ai_test_app`.

## Troubleshooting

| Message                                                            | Fix                                                                                   |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `DATABASE_URL: Invalid input: expected string, received undefined` | `.env` is missing in the repository root, or has no `DATABASE_URL` line               |
| `password authentication failed for user "market_ai_app"`          | Password in `.env` differs from the one in step 2                                     |
| `database "market_ai" does not exist`                              | Step 2 was not run, or failed because it ran together with step 1                     |
| `permission denied to create extension "citext"`                   | The database is not owned by `market_ai_app`; recreate it with `OWNER market_ai_app`  |
| Login code never arrives                                           | Without SMTP it is printed in the `pnpm dev` window; look for the latest 6-digit code |
| `Too many requests` on login                                       | Wait 15 minutes (OTP limit), or use another demo account                              |
| `connect ECONNREFUSED 127.0.0.1:5432`                              | PostgreSQL service is not running (Windows Services, "postgresql-x64-17")             |
