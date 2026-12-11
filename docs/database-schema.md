# Database schema

Migrations live in `apps/api/migrations` and are applied in file-name order by
`pnpm db:migrate`. Applied files are checksummed; editing one is rejected.

## Implemented (Phase 2)

| Table               | Purpose                                            | Key constraints                                                                                                                                     |
| ------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `companies`         | Supermarket companies (tenants)                    | Unique `code`; `default_currency` AZN; `is_demo` flag; soft delete                                                                                  |
| `branches`          | Branches of a company                              | Unique `(company_id, code)`; lat/lng ranges; `UNIQUE (company_id, id)` for composite FKs                                                            |
| `permissions`       | Permission catalogue (`module.verb`)               | Matches `packages/schemas` (tested)                                                                                                                 |
| `roles`             | System roles (`company_id` NULL) and company roles | Unique `(company_id, code)` with NULLS NOT DISTINCT; scope platform / company / branch                                                              |
| `role_permissions`  | Role to permission                                 | Composite PK                                                                                                                                        |
| `users`             | Accounts                                           | Unique `account_code` (`MA-100001`…), unique case-insensitive email; `(company_id, branch_id)` FK pins branch to company; trigger checks role scope |
| `user_permissions`  | Per-user grants or denials, optional branch        | Unique `(user_id, permission_id, branch_id)`                                                                                                        |
| `audit_logs`        | Append-only audit trail                            | Hash chain per company; triggers reject UPDATE, DELETE, TRUNCATE                                                                                    |
| `schema_migrations` | Applied migrations                                 | Version + SHA-256                                                                                                                                   |

System roles: `super_admin` (platform), `company_admin` (company), `branch_manager` and
`branch_employee` (branch). Permissions per role are in `0005_reference_data.sql`.

## Helper functions (`app` schema)

- `app.current_company_id()`, `app.current_user_id()`, `app.is_platform_admin()` read the transaction's tenant context.
- `app.verify_audit_chain(company_id)` recomputes the chain and returns the first broken row id, or NULL.

## Conventions

- UUID primary keys (`gen_random_uuid()`), except `audit_logs` (bigint identity, ordered).
- `created_at` / `updated_at` / `deleted_at` as `timestamptz`; `updated_at` maintained by trigger.
- Money will be stored as integer qapik.

## Planned

Phase 3: `user_sessions`, `otp_verifications`, `login_events`. Phase 4: `brands`, `categories`,
`product_groups`, `products`, `product_variants`, `product_barcodes`, `product_batches`. Phase 5:
`branch_inventory`, `stock_movements` (append-only). Later: sales and price history (partitioned),
forecasts, proposals, campaigns, transfers, approvals, alerts, notifications, integrations, reservations.
Audit log partitioning by month is planned for Phase 13 once volume is known.
