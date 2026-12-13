# API reference

Base path `/api/v1` (health is unversioned). JSON. The console calls the API through its own `/api/*`
proxy, so the session cookie (`ma_session`, httpOnly) is first-party.

Every route except `health`, `auth/login`, `auth/activate`, `auth/forgot`, `auth/otp/*` and `public/*` needs a signed-in session.
Permissions are checked on the server for every call; branch-scoped roles only see their own branch.
Users with a temporary password can reach only `auth/me`, `auth/password` and `auth/logout` until they
change it (`403 PASSWORD_CHANGE_REQUIRED`).

| Area          | Routes                                                                                                                                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Health        | `GET /health`                                                                                                                                                                                                                                    |
| Auth          | `GET auth/config` (sign-in mode) · `POST auth/login` (email_otp: `{identifier}` → code to the stored email of an allowed user; password_otp: `{identifier, password}` → code, or 409 `PASSWORD_NOT_SET` for an allowed account without a password; open: `{identifier}` → session) · `POST auth/activate` (password_otp, first password only: `{identifier}` → code, then `POST auth/password` with `{next}`) · `POST auth/forgot` (password_otp: `{identifier}` → code first; after verifying, `POST auth/password` with `{next}` needs no old password) · `POST auth/otp/verify` · `POST auth/otp/resend` · `POST auth/logout` · `GET auth/me` · `POST auth/password`                                                                                      |
| Catalog       | `GET catalog/meta` · `GET catalog/variants` · `GET catalog/variants/:id` · `GET catalog/barcode/:code` · `POST catalog/variants` · `DELETE catalog/variants/:id` (archives, never hard-deletes)                                                  |
| Inventory     | `GET inventory/batches` · `GET inventory/movements` · `POST inventory/receipts` · `POST inventory/movements` (removals go through anomaly scoring and may be held) · `POST inventory/movements/:id/reverse` · `POST inventory/batches/:id/block` · `POST inventory/expired/write-off` (bulk write-off of expired stock; needs `inventory.write_off` and `inventory.approve_removal`) |
| Approvals     | `GET approvals` · `POST approvals/:id/decision` (no self-approval)                                                                                                                                                                               |
| AI            | `POST ai/run` · `GET ai/simulate/:batchId` · `GET ai/proposals` · `POST ai/proposals/:id/decision` · `POST ai/proposals/:id/end` · `GET/PUT ai/config`                                                                                           |
| Campaigns     | `GET campaigns` · `GET campaigns/:id` · `POST campaigns` · `POST campaigns/:id/decision` · `POST campaigns/:id/end`                                                                                                                              |
| Transfers     | `GET transfers` · `POST transfers` · `POST transfers/:id/decision` · `/dispatch` · `/receive` · `/cancel`                                                                                                                                        |
| Organisation  | `GET/POST users` · `GET/PATCH users/:id` · `POST users/:id/reset-password` · `GET/POST branches` · `PATCH branches/:id` · `PATCH me/preferences` · `GET/PUT settings` · `POST settings/test-email`                                               |
| Notifications | `GET notifications` · `POST notifications/:id/read` · `POST notifications/read-all`                                                                                                                                                              |
| Security      | `GET security/overview` · `GET security/alerts` · `POST security/alerts/:id` · `GET security/audit` · `GET security/audit/verify` · `GET security/logins` · `GET security/sessions` · `POST security/sessions/:id/revoke`                        |
| Dashboard     | `GET dashboard/summary?branchId=&days=`                                                                                                                                                                                                          |
| Import        | `GET import/templates/:kind/:format` (kind products, batches, sales; format xlsx, csv, sql) · `POST import/preview` · `POST import/jobs/:id/commit` · `GET import/jobs` · `GET import/export/batches.xlsx`                                       |
| Public        | `GET public/stores/:code/deals` (no login; only sellable, approved, live discounts; expired batches never appear)                                                                                                                                |
| Preview       | `GET preview/overview` (only when `PREVIEW_API_ENABLED=true` and not production)                                                                                                                                                                 |

SQL import only reads `INSERT` rows from the file; the SQL is never executed.
Money is integer qapik (1 AZN = 100 qapik). Dates are `YYYY-MM-DD` in Asia/Baku.

## Vaxtı keçmiş partiyalar

- `GET /inventory/expired?branchId=` (`batch.view`): vaxtı keçmiş bütün partiyalar (hər status), filial üzrə və ya ümumi.
- `POST /inventory/expired/purge` (`inventory.write_off` + `inventory.approve_removal`), body `{ ids: [uuid] }`: seçilən vaxtı keçmiş partiyaları bazadan həmişəlik silir. Partiya, onun stok hərəkətləri, endirim təklifləri, kampaniya sətirləri və köçürmə sorğuları silinir. Satış tarixçəsi qalır (partiya bağı təmizlənir). Silinənlərin xülasəsi `stock.expired_purge` audit qeydində saxlanır. Yalnız bu əməliyyat transaksiya daxilində `app.purging_batches = 'on'` qoyur; stok jurnalının digər bütün dəyişikliklərinə (UPDATE, TRUNCATE) qadağa qalır (migrasiya 0020).

Şifrənin minimum uzunluğu 8 simvoldur (hərf və rəqəm).
