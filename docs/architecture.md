# Architecture

The full Phase 1 design (requirements, modules, diagrams, roadmap) is in the project's architecture
document. This file records what the code actually implements and the decisions behind it.

## Shape

- **Modular monolith API** (`apps/api`, NestJS). One deployable with strict module boundaries, so a
  stock change, its anomaly check and its audit record share one transaction.
- **AI engine** (`apps/api/src/ai`, TypeScript, inside the API). Demand forecast (EWMA with weekday
  factors), Mamdani fuzzy inference (rules R1 to R12) and profit-based price optimisation. It only
  writes proposals; a price changes after a person approves. See [ai-engine.md](ai-engine.md).
- **Front end**: one Next.js app (`apps/console`) holds the operations console and the public customer
  page (`/[locale]/deals`). It proxies `/api/*` to the API, so the session cookie is first-party.
- **Data**: PostgreSQL 16/17 is the only datastore. Sessions, OTP codes and rate limits live in
  PostgreSQL tables; no Redis is needed.
- **Integrations**: adapters per source (ERP, POS, SAP, CSV/Excel, REST, webhooks), inactive until a
  company configures credentials. No vendor endpoints are assumed.

## Multi-tenancy

Every tenant row carries `company_id`. Isolation has two walls:

1. API guards resolve the tenant from the authenticated session (never from the request body) and
   check role, permission and branch scope (Phase 3).
2. PostgreSQL row-level security, enabled and forced on every tenant table. `withTenant()` sets
   `app.company_id`, `app.user_id` and `app.platform_admin` per transaction with `set_config(..., true)`.

Branch scoping (a branch manager sees only their branch) is enforced in the API layer.

## Phases

| Phase | Scope                                  | State       |
| ----- | -------------------------------------- | ----------- |
| 1     | Requirements and architecture          | Done        |
| 2     | Database and backend foundation        | In progress |
| 3     | Authentication, OTP, permissions       | Not started |
| 4     | Product groups, products, batches      | Not started |
| 5     | Inventory and stock movement           | Not started |
| 6     | Fuzzy logic and AI forecasting         | Not started |
| 7     | Group discounts and price optimisation | Not started |
| 8     | Stock transfer                         | Not started |
| 9     | Security Center and approvals          | Not started |
| 10    | Headquarters and branch dashboards     | Not started |
| 11    | Customer website                       | Not started |
| 12    | Notifications and integrations         | Not started |
| 13    | Testing, optimisation, deployment      | Not started |

## Decisions

| Decision                                                                                         | Reason                                                                                            |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Plain SQL migrations with a small checksummed runner instead of an ORM migrator                  | RLS policies, triggers and partitions are first-class SQL; nothing hidden                         |
| `pg` driver directly for now                                                                     | Keeps transactions and tenant context explicit; a query builder can be added in Phase 4 if needed |
| Integration tests on a real PostgreSQL, one throwaway database per test file, as a non-superuser | RLS and triggers are what we test; mocks would hide them                                          |
