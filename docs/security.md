# Security

## Implemented (Phase 2)

- **Tenant isolation in the database.** Row-level security enabled and forced on every tenant table.
  Tests verify that one company cannot read, insert into or update another's rows, and that a
  connection without tenant context sees nothing.
- **Non-superuser application role.** Superusers bypass RLS, so the API and tests connect as an
  ordinary role (`NOSUPERUSER NOBYPASSRLS`).
- **Append-only audit log.** No UPDATE/DELETE policy exists, and triggers reject UPDATE, DELETE and
  TRUNCATE even if RLS is lifted. Each record's SHA-256 hash includes the previous record's hash
  (per company), and `app.verify_audit_chain()` detects tampering.
- **Integrity constraints.** A user's branch must belong to the user's company (composite FK); a
  user's role scope must match its attachment (trigger); emails are unique case-insensitively.
- **Secrets.** Only in environment variables; `.env` is git-ignored; `.env.example` holds placeholders.

## Known gaps, to close in later phases

- Production should run migrations as an owner role and the API as a separate role with DML grants
  only, so the API cannot drop the audit triggers. Today one role does both (development only).
- Authentication, OTP, rate limiting, lockout and session management: Phase 3.
- Branch-level authorisation guards: Phase 3.
- Anomaly detection on stock removals: Phases 5 and 9.

## OTP design (Phase 3)

Six digits, valid 5 minutes, at most 5 wrong attempts, single use, stored hashed, at most 3 sends per
15 minutes per account, compared in constant time, required after every password login for all roles.
