# Multi-business migration runbook (0022 – 0029)

This runbook is for whoever upgrades a CloudHouse Transport database to the multi-business schema. Migrations 0022–0027 turn the single company into **business #1**. 0028 (Phase 2) adds the platform tables and removes the temporary `DEFAULT 1` columns. 0029 (Phase 3) adds the per-business module switches.

These migrations are **not purely additive**. 0025, 0026 and 0027 replace constraints and the settings primary key. Every step has a guarded Down section, and the sequence has been rehearsed (see "Rehearsal"). Even so, **the backup is the primary way back**.

## What changes

| Migration | Change | Kind |
|---|---|---|
| 0022 | `businesses` table; business #1 created from the settings row | additive |
| 0023 | `business_memberships` (one per user for now), filled from `users.role` / `users.is_active`; `users.last_login_at` | additive |
| 0024 | `business_id` (NOT NULL, temporary DEFAULT 1, FK, index) on customers, vehicles, invoices, payments, banks, expense_categories, expenses, expense_attachments | additive |
| 0025 | Global uniques (invoice number, bank name, category name, vehicle number) become per business. Single-column FKs become composite `(business_id, …)` FKs | **replaces constraints** |
| 0026 | settings: primary key moves from `id` to `business_id`; `CHECK (id = 1)` dropped; tax and invoice wording columns added | **replaces the primary key** |
| 0027 | AED-only CHECKs replaced by a 3-letter code check (the business currency is enforced by the backend) | **replaces constraints** |
| 0028 | `platform_admins`, `platform_audit_log`; the temporary `DEFAULT 1` on `business_id` dropped; the legacy `settings.id` column dropped | **drops a column** |
| 0029 | `business_modules` (one row per business and module); every existing business gets dashboard, customers, invoices, expenses and staff turned on, which matches what it had before | additive |

None of them changes or deletes an existing row's values.

## Before

1. Stop the backend.
2. Back up with `pg_dump -Fc -h <host> -U <user> -d <db> -f before_tenancy_<date>.dump`. Check the file is not empty, and keep it until the release is accepted.
3. Record the fingerprint, and keep its output:
   ```sql
   SELECT 'users=' || count(*) FROM users UNION ALL SELECT 'customers=' || count(*) FROM customers
   UNION ALL SELECT 'invoices=' || count(*) || ' sum=' || coalesce(sum(total), 0) FROM invoices
   UNION ALL SELECT 'payments=' || count(*) || ' sum=' || coalesce(sum(amount), 0) FROM payments
   UNION ALL SELECT 'expenses=' || count(*) || ' sum=' || coalesce(sum(amount), 0) FROM expenses
   UNION ALL SELECT 'next_invoice=' || next_invoice_number FROM settings;
   ```
4. Check that the database is at 0021: `SELECT max(id) FROM gorp_migrations;` must return `0021_expense_attachments.sql`.

## Apply

- **Normal path:** start the new backend. It applies pending migrations at start-up.
- **Controlled path:** set `AUTO_MIGRATE=false` in `.env`, run `cloudhouse-backend -migrate-only`, check the result, then set `AUTO_MIGRATE=true` (or leave it false and use `-migrate-only` for every upgrade) and start normally.

If a migration fails, sql-migrate stops at that file. The 0025 pre-check reports duplicate invoice numbers, bank names, category names or vehicle numbers instead of guessing. Fix the reported rows, or restore the backup, then run again.

## Verify

1. Run `psql -d <db> -f seed/verify_tenancy.sql`. Every row must show `ok = t`.
2. Run the fingerprint query from step 3 again. It must be identical.
3. Sign in as the existing admin and as one staff member. Open a customer, an invoice and the dashboard, and create and delete a test expense.

## Membership resync

During the compatibility period `users.role` / `users.is_active` and the membership are written together. If an older backend version ran against the new schema and created or changed accounts, this restores the memberships. It is safe to run more than once:

```sql
BEGIN;
INSERT INTO business_memberships (user_id, business_id, role, is_active, created_by, created_at)
SELECT id, 1, role, is_active, created_by, created_at FROM users WHERE role IN ('admin', 'mechanic')
ON CONFLICT DO NOTHING;
-- only for business #1 accounts, whose users row is the source of truth in an old backend
UPDATE business_memberships m SET role = u.role, is_active = u.is_active
FROM users u WHERE u.id = m.user_id AND m.business_id = 1 AND (m.role <> u.role OR m.is_active IS DISTINCT FROM u.is_active);
COMMIT;
```

Then run `seed/verify_tenancy.sql` again.

## Roll back

**Preferred: restore the backup.**
```
dropdb <db>        # or restore into a new database and switch DB_NAME
createdb <db>
pg_restore --no-owner -d <db> before_tenancy_<date>.dump
```
Then deploy the previous backend version. Anything written after the upgrade is lost, so roll back early or export the new rows first.

**Scripted: run the Down sections**, while only business #1 exists. Every Down refuses to run once a second business exists, because collapsing businesses would mix their data. The Down sections:
- restore the original constraint names;
- restore the settings `id` primary key;
- restore the AED-only checks (refused if any non-AED row exists).

Rehearse first. The rehearsal test below runs exactly this.

## Rehearsal

`rehearsal/rehearsal_test.go` runs on `cloudhouse_rehearsal_test` only:
- the database name is fixed in code;
- the database named in `.env` is refused;
- `current_database()` is checked before anything runs.

Restore a copy of the data into that database, then run:

```
REHEARSAL_DB_HOST=localhost REHEARSAL_DB_PORT=5432 REHEARSAL_DB_USER=postgres REHEARSAL_DB_PASSWORD=... \
REHEARSAL_DB_NAME=cloudhouse_rehearsal_test go test -count=1 -v ./rehearsal/
```

It works in five steps:
1. Records the schema and a checksum of every row.
2. Migrates up, then checks the data and runs `verify_tenancy.sql`.
3. Undoes back to 0021, then checks that the schema and data equal the originals.
4. Migrates up again.
5. Checks the data once more.

## Integration tests

`routers/` integration tests run on `cloudhouse_test` only, under the same guard:

```
TEST_DB_HOST=localhost TEST_DB_PORT=5432 TEST_DB_USER=postgres TEST_DB_PASSWORD=... TEST_DB_NAME=cloudhouse_test go test -count=1 ./routers/
```
