# CLAUDE.md

Guidance for AI assistants and engineers working in this repository.

## Product rules that code must never break

- Expired batches are never offered for sale or listed to customers.
- Discount, transfer and write-off decisions are per batch. Never merge batches with different expiry dates.
- Stock changes and audit records are append-only. Corrections are new reversing rows.
- Prices below cost require the `price.approve_below_cost` permission and must show the expected loss.
- Access rules are enforced on the backend (API guards and PostgreSQL row-level security), never only in the UI.
- Demo data is labelled (`is_demo = true`, company code is `DEMO`, visible name stays `Market AI`, employees use `@demo.market-ai.test` e-mails). Never present it as real business data.
- Do not claim an integration (email, ERP, POS, payment, maps) works until it has been configured and tested.
- No secrets in code or frontend bundles. Configuration comes from environment variables.

## Conventions

- TypeScript strict mode everywhere. Shared constants live in `packages/schemas`.
- Database changes are new files in `apps/api/migrations/NNNN_name.sql`. Never edit an applied migration;
  the migrator rejects changed checksums. The only exception is the explicit `ACCEPTED_EARLIER_CHECKSUMS` list in
  `apps/api/src/database/migrator.ts` (0023, corrected once after production had applied it); do not add to it.
- Every tenant table has `company_id`, row-level security enabled and forced, and a policy using
  `app.current_company_id()` / `app.is_platform_admin()`.
- All tenant work goes through `withTenant(pool, ctx, fn)` so the context is set per transaction.
- Write the audit record in the same transaction as the change (`AuditService.record(client, ...)`).
- Money is integer qapik (1 AZN = 100 qapik). Timestamps are `timestamptz` in UTC, displayed in Asia/Baku.
- UI text comes from translation files: `az` (default), `en`, `ru`.
- The application connects as a non-superuser role; superusers bypass row-level security.

## Commands

```bash
pnpm typecheck
pnpm test          # needs DATABASE_ADMIN_URL
pnpm db:migrate    # needs DATABASE_URL
pnpm format
```

## Workflow

Work in the phases listed in docs/architecture.md. For each phase: objective, dependencies, design,
working code, tests, fixes, docs update, and a report of what is done and what is not.
