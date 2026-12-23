# CloudHouse Transport: Super Admin and Multi-Business Implementation Plan

**Status:** Planning document (revision 2, approved architecture), not yet implemented
**Date:** 22 Dec 2026
**Branch at time of analysis:** `feature/mobile-app`
**Scope:** turn CloudHouse Transport into a multi-business platform where one Super Admin creates, customises, suspends, archives, deletes and manages independent transport businesses from one central web console, following the Super Admin concept of the POS project.

> This document is a plan only. No application code, configuration or migration has been changed. File and line references were checked against the repository on 22 Dec 2026. Migration numbers from 0022 onwards are proposals.

---

## Contents

1. [Existing project architecture analysis](#1-existing-project-architecture-analysis)
2. [Existing POS Super Admin analysis](#2-existing-pos-super-admin-analysis)
3. [Reusable concepts and architectural differences](#3-reusable-concepts-and-architectural-differences)
4. [Proposed Super Admin architecture](#4-proposed-super-admin-architecture)
5. [Database schema and migration requirements](#5-database-schema-and-migration-requirements)
6. [Backend API implementation plan](#6-backend-api-implementation-plan)
7. [Frontend screen and component implementation plan](#7-frontend-screen-and-component-implementation-plan)
8. [Authentication and role-based access-control strategy](#8-authentication-and-role-based-access-control-strategy)
9. [Multi-business data isolation strategy](#9-multi-business-data-isolation-strategy)
10. [Business customisation and module management workflow](#10-business-customisation-and-module-management-workflow)
11. [Impact on existing modules](#11-impact-on-existing-modules)
12. [Implementation phases and task breakdown](#12-implementation-phases-and-task-breakdown)
13. [Dependencies and potential risks](#13-dependencies-and-potential-risks)
14. [Testing and validation strategy](#14-testing-and-validation-strategy)
15. [Final implementation checklist](#15-final-implementation-checklist)

### Decisions already made

| Topic | Decision |
|---|---|
| Super Admin console | A separate web console, `superadmin-web/` (React + Vite + TypeScript), kept in this repository. |
| Roles | Fixed roles: **Super Admin** (platform), **Business Admin** (existing `admin`), **Staff** (existing `mechanic`). There is no role editor, but the boundary between Business Admin and Staff is tightened (§8.3). **Superseded 2026-12-23:** the business-level admin role was removed; Staff is the only business role and has every permission (migration 0035, `SUPERADMIN_PARITY_AUDIT.md` #71–73). |
| Essential scope | Multi-business tenancy, platform auth, business lifecycle, customisation (including a logo on invoices), per-business currency and timezone, module management, role boundaries, data isolation, platform audit log, login-as, export and permanent deletion. |
| Optional scope | SaaS subscription and billing, delivered as a **separate pack** behind `SAAS_BILLING_ENABLED` (Phase 6). The core works fully without it. |
| Tenancy model | One shared database and schema with a `business_id` column. Scoping is done in the application, backed by database constraints. |
| Existing data | Becomes **business #1** ("CLOUDHOUSE TRANSPORT"), with no behaviour change except the Staff permission boundary. |

### Review points in revision 2 and where they are answered

| # | Review point | Sections |
|---|---|---|
| 1 | Currency and timezone set per business | §1.6, §5, §6.6, §7.3, §10.1 |
| 2 | Global email uniqueness, and users who work in more than one business | §5 (0023), §8.2 |
| 3 | Access boundaries between Business Admin and Staff | §8.3 |
| 4 | Stronger isolation, with automated tests for every API and every relationship | §9, §14 |
| 5 | Login-as security, a visible indicator, and full audit | §8.5, §10.4 |
| 6 | Suspension and archiving kept separate from permanent deletion | §10.3 |
| 7 | Module design ready for drivers, trips, fleet, fuel and GPS | §10.5 |
| 8 | Essential Super Admin features separated from optional billing | §4.3, §12 |

---

## 1. Existing project architecture analysis

### 1.1 Repository layout

| Path | Contents |
|---|---|
| `backend/` | Go API: Echo v4, GORM with the Postgres driver (pgx v5), `rubenv/sql-migrate`, `golang-jwt/jwt/v5`, bcrypt, `shopspring/decimal`. It started as a copy of the billing-app backend and has its own databases (`cloudhouse_transport_test` for development, `cloudhouse_test` for integration tests). |
| `app/` | Expo Router routes. They are thin re-exports of the screens in `src/features`. |
| `src/` | Mobile app code: `core/` (HTTP, services, types, rules, utils, `permissions.ts`), `features/`, `hooks/`, `store/`, `storage/`, `theme/`, `ui/`. |
| `test/` | Jest tests (jest-expo preset with Testing Library). |
| `design/` | `DESIGN_SPEC.md` and the approved UI HTML. |

There is **no web frontend** in this repo. The mobile app (Expo 58, React Native 0.88, iOS and Android only) is the only client.

### 1.2 Backend conventions (to be followed by all new code)

- **File layout:** one file per module in each of `models/`, `controllers/` and `routers/`. Each router function takes `*echo.Echo`. Paths are package variables shaped like `/api/v1/users/:user_id/<resource>`.
- **Handlers** are plain `func X(c echo.Context) error` functions using the global `config.DB`. There is no service or repository layer.
- **Validation is hand-written:** `cleanXInput` / `checkXInput` functions return an error message (trim, length limits in runes, patterns from `config/regex.go`). Partial updates use pointer fields.
- **Responses:** `{"success": true, "message": ..., "data": ...}`. Lists return `{"success": true, "message": {page, limit, total, total_pages, data}}`. Errors return `{"success": false, "error": "readable sentence"}`.
- **Transactions** use `config.DB.Transaction` with `clause.Locking{Strength: "UPDATE"}`. Errors meant for the user are wrapped in `TxError` (`controllers/helper.go:26`) and returned through `txFailure` (`controllers/invoice.go:182`).
- **Migrations** are plain SQL with `-- +migrate Up/Down`. They are written to be safe to re-run (`IF NOT EXISTS`, DO blocks inside `StatementBegin/End`), and constraints are named `chk_`, `uq_`, `idx_`. **They run automatically at startup**: `InitDB` calls `RunMigrations()` and then `SeedAdmin()` (`config/database.go:46-47`), and `migrate.Exec(..., migrate.Up)` applies every pending file (`config/database.go:60`).
- **Money** uses `decimal.Decimal` stored as NUMERIC(14,2). Database timestamps are UTC (`config/database.go:35-39`).

### 1.3 Authentication today

- **Login:** `POST /api/v1/login` → `controllers/login.go:38`, rate limited by `auth.LoginRateLimit()` (`auth/auth.go:154`, in memory, per IP).
  - The user is found with `lower(email) = ? AND is_active = true` (`login.go:48`) and the password is checked with bcrypt (`common/security.go`).
- **Token:** an HS256 JWT valid for 12 h with claims `user_id`, `role` and `pwv` (when the password last changed). There is no refresh token. `GET /session` returns fresh permissions, and a password change issues a new token.
- **`authenticate`** (`auth/auth.go:78`) runs on every request:
  - It parses the token.
  - It checks that the path's `:user_id` equals the token's `user_id` (`auth/auth.go:84`).
  - It reloads the user and requires the account to be active, with the same role and the same password version as when the token was issued.
  - It stores the user in the context (`CurrentUser`, `auth/auth.go:123`).
- **Middleware:** `UserMiddleware` (`auth/auth.go:98`) only authenticates. `Require(permission)` (`auth/auth.go:108`) also checks one permission.
- **Duplicate check:** each controller also calls `FindActiveUser(c.Param("user_id"))` (`controllers/helper.go:77`), which repeats what the middleware already did.

### 1.4 Authorization today

- **Roles:** `admin` and `mechanic`, which the UI shows as "Staff" (`auth/permissions.go:3-7`). There are 23 permissions (`auth/permissions.go:9-50`).
- **Both roles get every permission:**
  ```go
  // auth/permissions.go:55-58
  var rolePermissions = map[string][]string{ RoleAdmin: allPermissions, RoleStaff: allPermissions }
  ```
  `auth/permissions_test.go` tests that the two roles are identical.
- **Staff management** works only on `role = 'mechanic'` accounts (`findStaff`, `controllers/staff.go:58-64`). The list query is at `staff.go:80`.
- **Mobile client:**
  - It mirrors the permission list in `src/core/permissions.ts`.
  - `userCan` (`src/core/permissions.ts:34`) **returns true when the user has no permissions list**. This fallback has to change to deny.
  - Tabs are guarded with `Tabs.Protected` in `app/(app)/(tabs)/_layout.tsx:49-60`.

### 1.5 Single-company assumptions found in the code

| Area | Location | Problem |
|---|---|---|
| Settings row | `migrations/0005_create_settings.sql`: `id INTEGER PK DEFAULT 1 CHECK (id = 1)` | Only one company can exist |
| Reading and writing settings | `controllers/setting.go:78`, `:93`, `:156` (`First(&setting, 1)`) | Hard-coded `id = 1` |
| Invoice numbering | `controllers/helper.go:117-159`: `ReleaseInvoiceNumber` (`:119`, `:137`) and `NextInvoiceNumber` (`:143`, `UPDATE settings … WHERE id = 1`) | One counter shared by all |
| Dashboard raw SQL | `controllers/dashboard.go:77,81,85` and `controllers/dashboard_expense.go:71,77` | No filter by company |
| Vehicle-owner lookup | `controllers/helper.go:219-237` (`FindVehicleOwners`) | Searches every customer |
| Customer phone uniqueness | `controllers/customer.go:121` and `:231` | Checked across all customers |
| Staff list and lookup | `controllers/staff.go:58-64`, `:80` | Every user in the database |
| Email uniqueness | `0001_create_users.sql:6` (column `UNIQUE`) and `0019_staff_accounts.sql:16` (`uq_users_email_lower`) | Unique across the whole database (kept, see §8.2) |
| Invoice number uniqueness | `0003_create_invoices.sql:7` (`invoice_number … UNIQUE`) | Unique across the whole database |
| Bank names | `0013_banks_and_payment_bank.sql:10` (`uq_banks_name`) | Unique across the whole database |
| Vehicle numbers | `0018_vehicle_number_unique.sql:11` (`idx_vehicles_number_unique`) | Unique across the whole database |
| Expense categories | `0020_create_expenses.sql:12` (`uq_expense_categories_name`), plus 8 default rows inserted by that migration | Unique across the whole database, and the defaults exist only once |
| Company name | `0011_invoice_template_fields.sql` seeds `company_name = 'CLOUDHOUSE TRANSPORT'` | Single brand |

### 1.6 Currency and timezone hard-coding (review point 1)

**Backend:**
- `controllers/helper.go:30`: `var Currencies = map[string]bool{"AED": true}`.
- `controllers/helper.go:93-96`: `Today()` uses `time.FixedZone("Dubai", 4*60*60)`. This is the backend's only clock, used for "future payment", overdue status and the year in invoice numbers.
- `controllers/customer.go:52,67`, `controllers/dashboard.go:71,74`, `controllers/expense.go:122,380` and `controllers/invoice.go:66`: AED defaults, and the error message "Currency must be AED".
- Database CHECK constraints: `0009_remove_inr.sql:9` (`chk_customers_default_currency = 'AED'`), `0009_remove_inr.sql:11` (`chk_invoices_currency = 'AED'`) and `0020_create_expenses.sql:35` (`chk_expenses_currency = 'AED'`).

**Mobile:**
- `src/core/types/api-types.ts:2`: `CURRENCIES = ["AED"]`.
- `src/core/utils/format.ts:5`: `DUBAI_OFFSET_MS` (a fixed +4 hours), used at `:54`, `:65` and `:69`. The `"AED "` prefix is at `:20` and `:33-36`.
- Also: `src/core/utils/period.ts`, `src/core/rules/settings-rules.ts:5`, `src/core/rules/invoice-rules.ts:142`, `src/features/invoices/document/draft-preview.ts:36` and `src/hooks/queries.ts:88` (`dashboardService.get(userId, "AED", …)`).
- `src/core/utils/invoice-calc.ts:115-120`: the amount in words is in Dirhams and Fils.
- Labels: "Amount (AED)" in `expense-form.tsx:142`, `invoice-form.tsx:188`, `item-sheet.tsx:95`, `payment-sheet.tsx:148,162`; the table headers in `invoice-html.ts:98`; `ui/hero.tsx:26`.
- UAE-specific wording: `settings.company_trn` and "VAT".

### 1.7 Other relevant facts

- **Expense attachments** are stored in Postgres as BYTEA (`0021_expense_attachments.sql`, `controllers/expense_attachment.go`): at most 5 files of 5 MB each, type checked from the file contents.
- **There is no logo storage.** The app logo is the bundled `assets/logo.png`.
- **Invoice PDFs are made on the phone:** `src/features/invoices/document/invoice-html.ts` builds the HTML and `invoice-pdf.ts` (`expo-print`) turns it into a PDF. Company details come from `GET /setting`.
- **Mobile session:**
  - The token, user and expiry are kept in SecureStore.
  - The TanStack Query cache is encrypted in MMKV and keyed by a cache buster, `"v2:" + id + ":" + email` (`src/features/auth/session.ts:59`).
  - A 401 locks the app behind the sign-in overlay without unmounting it.
- **CORS** allows every origin (`routers/route.go:10`, `AllowOrigins: []string{"*"}`). `FRONTEND_URL` is read into `config.ApiURL` but never used (`config/database.go:31`).
- **Mobile plan rule F11:** API changes must stay backward compatible, because installed apps have no version check (`MOBILE_IMPLEMENTATION_PLAN.md`).

---

## 2. Existing POS Super Admin analysis

Reference: `C:\Users\Gopika krishna S\Downloads\POS` (`pos-backend/` Go/Echo/GORM/Postgres; `pos-application/` React 19 + Vite).

> **Note:** `POS/MULTI_BUSINESS_ARCHITECTURE.md` describes a different product ("CloudHouse Gold", Gin + Next.js with RLS). It was **not** used as a description of POS. Only its "known gaps" list was read as a checklist.

### 2.1 How POS does it

| Concern | POS implementation |
|---|---|
| Super Admin identity | Separate `super_admins` table (`migrations/0001_create_super_admins.sql`). Token `user_type=super_admin`. Route guard `auth.SuperAdminAuth` checks the path `:user_id` against the token (`auth/auth.go:189-191, 218-275`). |
| Tenancy | Two levels: `clients` (business) and `client_purchases` (shop, `shop_code` slug). Every shop table has `client_purchase_id`, and every query adds `.Where("client_purchase_id = ?")` **by hand**. |
| Tenant on each request | The JWT carries a session id. `checkAppSession` joins sessions → users → shops → businesses → packages **on every request** (`auth/auth.go:279-307`), so suspensions and permission changes apply immediately. |
| Business creation | One transaction: business, shop, plan options, default `shop_admin` login, seeded categories and roles, first charges (`Superadmin/controllers/business.go:457-608`). SMTP settings are saved *outside* the transaction. |
| Suspension | A reason is required. Sessions are deleted. Login returns 403 "business is suspended", and any later API call returns 401. |
| Deletion | A "soft delete" that renames emails and codes to `deleted-<id>-…`. The UI still calls it "Delete business permanently". |
| Customisation | A `brand_details` JSONB column (name, logo, colours, fonts, print header). Logo upload allows SVG and is served publicly. |
| Modules | `options.modules` in plan packages, plus per-shop clones, plus `clients.allow_*` columns. Server enforcement is skipped for some business types (`businesstype/middleware.go:56-67`). |
| Dashboard and audit | `GET /overview` returns counts. `client_audit_log` records the action, a free-text detail, the reason and the actor email. There is no IP address and no before/after data. |
| Login-as | A one-time code valid for 1 minute, held **in memory**. The impersonated session is not attributed to the super admin. |
| Console | Routes under `/superadmin`; a `BusinessWizard`, `BusinessDetailPage` and audit page. A demo backend is used **by default**. |

### 2.2 Weaknesses not to copy

1. **Hand-written tenant filters in about 300 places.** One forgotten filter leaks data between businesses.
2. **Module enforcement skipped** for some business types. Hiding a module in the frontend depends on build flags.
3. **Feature toggles scattered across 4 places:** package options, per-shop snapshots, cloned packages, and a growing list of `allow_*` columns.
4. **Login-as codes kept in memory**, so they break on restart or with more than one server. Impersonated actions are not attributed.
5. **SVG logos served publicly** (a stored-XSS risk).
6. **Creating a business can partly fail** (SMTP is saved outside the transaction).
7. **"Permanent delete" only renames rows.** There is no export, no retention period and no real purge.
8. **No seed for the Super Admin, no rate limit on its login, no MFA**, and no way to deactivate a super admin.
9. **POS-only concepts:** licences, seats, tills, desktop builds, business types and engines, restaurant features, India/UAE-only country logic.

---

## 3. Reusable concepts and architectural differences

### 3.1 Reused from POS (as concepts, not code)

| Concept | How Transport uses it |
|---|---|
| Separate platform identity and token surface | A `platform_admins` table and tokens with `aud=platform`, so platform and business tokens can't reach each other's routes |
| Re-checking against the database on every request | Transport already does this in `authenticate`. It is extended to reload the membership and the business. |
| Business creation in one transaction | `ProvisionBusiness`, with **nothing** saved outside the transaction |
| A required reason on destructive actions, and audit rows that outlive the business | `platform_audit_log.business_id ON DELETE SET NULL`, plus a snapshot of the name |
| Readable messages for suspended businesses | 403 at login and 401 mid-session, both with a readable message |
| Login-as for support | Rebuilt: the code is stored in the database, hashed and single use; read-only by default; time-limited; every request audited |
| Wizard-style creation of a business in the console | Business & locale → Contact & branding → Modules → Admin user → Review |

### 3.2 Redesigned for Transport

| POS | Transport |
|---|---|
| Two tenant levels (business and shop) | **One level: business.** Transport has no shops or branches. |
| Tenant filter written by hand on every query | One `Scoped()` helper, an AST test that forbids unscoped access, and composite foreign keys |
| Module toggles in 4 places | One **module registry** in code and one `business_modules` table |
| Modules enforced only for some business types | Enforced on the server for every business, on every route |
| Soft delete by renaming | A real lifecycle: **active ⇄ suspended, archived ⇄ restored, deletion requested, then purge** with export and step-up confirmation |
| Billing mixed into business management | Billing is an **optional, separable pack** behind a flag |
| Users belong to shops through `app_user_shops` | Users belong to businesses through **memberships**, one per user for now, ready for several |
| Branding stored as JSONB | Typed columns: logo BYTEA, name, contact, tax labels. Branding is small and fixed, so JSON flexibility isn't needed. |

---

## 4. Proposed Super Admin architecture

### 4.1 Overview

```
┌─────────────────────────┐        ┌─────────────────────────────┐
│  superadmin-web (React/Vite) │        │  Mobile app (Expo)          │
│  Super Admin console    │        │  Business Admin and Staff   │
└───────────┬─────────────┘        └──────────────┬──────────────┘
            │ /api/v1/platform/*                  │ /api/v1/users/:user_id/*
            │ aud = platform                      │ aud = business (default)
            ▼                                     ▼
┌──────────────────────────────────────────────────────────────────┐
│ Go / Echo backend (one service)                                   │
│  PlatformAuth                        UserMiddleware                │
│                                       → BusinessContext            │
│                                       → RequireModule(key)         │
│                                       → Require(permission)        │
│  controllers/platform_*.go           controllers/*.go using Scoped │
└───────────────────────────────┬──────────────────────────────────┘
                                ▼
                 PostgreSQL (one database, business_id column)
```

### 4.2 Request pipeline for business users

1. Parse and verify the token. Platform tokens are refused here.
2. Check the path `:user_id` against the token (existing check).
3. Reload the **user** (still active, password version matches) and the **membership** (active, role matches the token's role).
4. Reload the **business**. Refuse the request when its status is `suspended` or `archived`, when deletion has been requested, or (only when billing is on) when it is past `expires_on + grace_days`.
5. If the token carries an `imp` claim, load the impersonation session and check it is valid and not ended or expired. Enforce read-only mode.
6. Put the business id, locale (currency and `*time.Location`), enabled modules and impersonation info into the request context.
7. `RequireModule(key)` and `Require(permission)` run on the route.
8. The handler uses `Scoped(c, "<table>")`, so `business_id` always comes from the context.

### 4.3 Essential core vs optional SaaS pack (review point 8)

| Layer | Contents | Can be turned off? |
|---|---|---|
| **Essential core** (Phases 1–5) | Tenancy and isolation, platform auth, business CRUD and lifecycle, provisioning, customisation and logo, per-business locale, module registry, role boundaries, platform audit, login-as, export and purge | No |
| **Optional SaaS pack** (Phase 6) | Plans, subscriptions, the expiry gate, platform charges and payments to businesses, plan limits (`max_staff`) | Yes: `SAAS_BILLING_ENABLED=false` (the default) |

**Rules for keeping the two apart:**
- No core code path depends on billing tables.
- Modules are **never** tied to plans. A plan can only suggest default modules when a business is created.
- With the flag off:
  - there is no expiry gate;
  - billing endpoints return 404;
  - billing UI is hidden in the console and the app;
  - `/session` leaves out `subscription`.

### 4.4 Web console technology

- **Stack:** React + Vite + TypeScript, react-router, TanStack Query and axios. This matches the mobile app's data layer and the billing-app/POS web stack the team already knows.
- **Styling:** colours and fonts taken from `src/theme/theme.ts` as CSS variables, so the console looks like the same product.
- **Session:** token in `sessionStorage` (it doesn't outlive the tab), 8 h expiry. Strict CSP. No third-party scripts.
- **Build and deploy:** a static build (`superadmin-web/dist`), served over HTTPS. The hosting URL is an open item (§13).

---

## 5. Database schema and migration requirements

### 5.1 Migration sequence

Numbering continues after the last existing migration, `0021_expense_attachments.sql`. Each migration belongs to exactly one phase and depends only on earlier numbers. If Phase 6 (optional) is built after other later work, it takes the next free number. Only its dependency on 0022 matters.

| # | File (proposed) | Phase | Depends on | Content |
|---|---|---|---|---|
| 0022 | `0022_create_businesses.sql` | 1 | 0021 | Creates `businesses` (§5.2) and inserts business #1 using `company_name`, phone, email and address from `settings` row 1, with `currency='AED'`, `timezone='Asia/Dubai'`, `code='cloudhouse'`. |
| 0023 | `0023_business_memberships.sql` | 1 | 0022 | Creates `business_memberships`. Backfills one row per user (business 1, `role` = users.role, `is_active` = users.is_active). Adds `users.last_login_at`. Keeps `users.role` and `users.is_active` (still read by the old binary, see §5.5). |
| 0024 | `0024_business_id_columns.sql` | 1 | 0022 | Adds `business_id INTEGER NOT NULL DEFAULT 1 REFERENCES businesses(id)` and an index to: customers, vehicles, invoices, payments, banks, expense_categories, expenses, expense_attachments. **The `DEFAULT 1` is temporary** and keeps rollback possible (§5.5). |
| 0025 | `0025_business_scoped_constraints.sql` | 1 | 0024 | Moves unique rules and foreign keys to per-business versions (§5.3). Runs duplicate pre-checks first and raises an error listing the problems. |
| 0026 | `0026_settings_per_business.sql` | 1 | 0022 | `settings`: adds `business_id` (backfill 1), drops `CHECK (id = 1)`, makes `business_id` the primary key (the old `id` column is dropped in the same migration, after GORM moves to `business_id`). Adds `tax_label` (default `'VAT'`), `tax_id_label` (default `'TRN'`), `invoice_footer_note`, `default_payment_terms`. |
| 0027 | `0027_currency_per_business.sql` | 1 | 0022 | Drops `chk_customers_default_currency`, `chk_invoices_currency`, `chk_expenses_currency` (AED only) and adds `CHECK (currency ~ '^[A-Z]{3}$')` versions. Matching the business currency is enforced in code (§10.1). |
| 0028 | `0028_platform_admins_and_audit.sql` | 2 | 0022 | Creates `platform_admins` and `platform_audit_log`. **Drops the temporary `DEFAULT 1`** from every `business_id` column, so an insert that forgets `business_id` fails before a second business can exist. |
| 0029 | `0029_business_modules.sql` | 3 | 0022 | Creates `business_modules`. Business #1 gets every core module enabled. |
| 0030 | `0030_impersonation_sessions.sql` | 4 | 0028 | Creates `impersonation_sessions`. Adds the FK `platform_audit_log.impersonation_id → impersonation_sessions(id) ON DELETE SET NULL`. |
| — | *(none)* | 5 | 0022 | Export and purge use the `businesses.deletion_requested_at` and `purge_after` columns created in 0022. |
| 0031 | `0031_saas_billing.sql` | 6 (optional) | 0022, 0028 | Creates `plans`, `business_subscriptions`, `business_charges`, `business_payments`. Business #1 gets an open-ended subscription. |

**Why this order:** 0022–0027 contain only the tenancy foundation, and the existing app keeps working against business #1. 0028 removes the safety defaults only together with the code that can create a second business.

### 5.2 New tables

```sql
-- 0022
CREATE TABLE businesses (
  id                     SERIAL PRIMARY KEY,
  name                   TEXT NOT NULL,
  code                   TEXT NOT NULL,                 -- slug used in the console and audit; lower-case a-z0-9-
  status                 TEXT NOT NULL DEFAULT 'active',
  status_reason          TEXT,
  status_changed_at      TIMESTAMP,
  contact_name           TEXT NOT NULL DEFAULT '',
  contact_email          TEXT NOT NULL DEFAULT '',
  contact_phone          TEXT NOT NULL DEFAULT '',
  address                TEXT NOT NULL DEFAULT '',
  country                TEXT NOT NULL DEFAULT 'AE',    -- ISO 3166-1 alpha-2
  currency               TEXT NOT NULL DEFAULT 'AED',   -- ISO 4217, from the supported catalogue (§10.1)
  timezone               TEXT NOT NULL DEFAULT 'Asia/Dubai', -- IANA name
  logo                   BYTEA,
  logo_type              TEXT,                          -- image/png | image/jpeg | image/webp
  logo_updated_at        TIMESTAMP,
  deletion_requested_at  TIMESTAMP,
  purge_after            TIMESTAMP,
  created_by_admin       INTEGER,                       -- FK added in 0028
  created_at             TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_businesses_status   CHECK (status IN ('active','suspended','archived')),
  CONSTRAINT chk_businesses_currency CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT chk_businesses_code     CHECK (code ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  CONSTRAINT chk_businesses_purge    CHECK (purge_after IS NULL OR deletion_requested_at IS NOT NULL)
);
CREATE UNIQUE INDEX uq_businesses_code ON businesses (code);
CREATE INDEX idx_businesses_status ON businesses (status);

-- 0023
CREATE TABLE business_memberships (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_id  INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  role         TEXT NOT NULL,                     -- 'admin' | 'mechanic'
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_business_memberships_role CHECK (role IN ('admin','mechanic')),
  CONSTRAINT uq_business_memberships_user_business UNIQUE (user_id, business_id)
);
-- One business per user for now; dropping this index enables multi-business users (§8.2).
CREATE UNIQUE INDEX uq_business_memberships_one_per_user ON business_memberships (user_id);
CREATE INDEX idx_business_memberships_business ON business_memberships (business_id, role);

-- 0028
CREATE TABLE platform_admins (
  id                   SERIAL PRIMARY KEY,
  name                 TEXT NOT NULL,
  email                TEXT NOT NULL,
  password_hash        TEXT NOT NULL,
  is_active            BOOLEAN NOT NULL DEFAULT TRUE,
  password_changed_at  TIMESTAMP,
  last_login_at        TIMESTAMP,
  created_at           TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX uq_platform_admins_email_lower ON platform_admins (lower(email));

CREATE TABLE platform_audit_log (
  id                BIGSERIAL PRIMARY KEY,
  admin_id          INTEGER REFERENCES platform_admins(id) ON DELETE SET NULL,
  admin_email       TEXT NOT NULL,          -- snapshot
  business_id       INTEGER REFERENCES businesses(id) ON DELETE SET NULL,
  business_name     TEXT,                   -- snapshot, survives purge
  action            TEXT NOT NULL,          -- e.g. business.create, business.suspend, module.update, impersonation.request
  reason            TEXT,
  detail            JSONB NOT NULL DEFAULT '{}',   -- {"before": {...}, "after": {...}} or request info
  impersonation_id  INTEGER,                -- FK added in 0030
  ip                TEXT,
  user_agent        TEXT,
  created_at        TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_platform_audit_log_business ON platform_audit_log (business_id, created_at DESC);
CREATE INDEX idx_platform_audit_log_action   ON platform_audit_log (action, created_at DESC);

-- 0029
CREATE TABLE business_modules (
  business_id       INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  module_key        TEXT NOT NULL,
  enabled           BOOLEAN NOT NULL DEFAULT TRUE,
  config            JSONB NOT NULL DEFAULT '{}',
  updated_at        TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_by_admin  INTEGER REFERENCES platform_admins(id) ON DELETE SET NULL,
  PRIMARY KEY (business_id, module_key)
);

-- 0030
CREATE TABLE impersonation_sessions (
  id               SERIAL PRIMARY KEY,
  admin_id         INTEGER NOT NULL REFERENCES platform_admins(id) ON DELETE RESTRICT,
  business_id      INTEGER REFERENCES businesses(id) ON DELETE SET NULL,
  target_user_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  mode             TEXT NOT NULL DEFAULT 'read',      -- 'read' | 'write'
  reason           TEXT NOT NULL,
  code_hash        TEXT NOT NULL,                     -- SHA-256 of the one-time code
  code_expires_at  TIMESTAMP NOT NULL,
  code_used_at     TIMESTAMP,
  started_at       TIMESTAMP,
  expires_at       TIMESTAMP,                         -- started_at + 60 min
  ended_at         TIMESTAMP,
  ended_by         TEXT,                              -- 'admin' | 'business' | 'expired' | 'admin_deactivated'
  ip               TEXT,
  user_agent       TEXT,
  created_at       TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_impersonation_mode CHECK (mode IN ('read','write'))
);
```

**Optional billing pack (0031):**
- `plans(id, name, price NUMERIC(14,2), currency, cycle monthly|yearly, max_staff NULL, default_modules JSONB, is_active)`
- `business_subscriptions(id, business_id, plan_id, price, currency, cycle, starts_on, expires_on NULL, grace_days, status active|cancelled, notes)`
- `business_charges(id, business_id, subscription_id NULL, description, amount, vat_amount, due_on, status due|paid|cancelled)`
- `business_payments(id, charge_id, business_id, amount, paid_on, mode, reference)`

### 5.3 Constraint changes in 0025 (review point 4: relationships)

**Unique rules: from global to per business**

| Before | After |
|---|---|
| `invoices.invoice_number UNIQUE` (0003) | `uq_invoices_business_number (business_id, invoice_number)` |
| `uq_banks_name (lower(name))` (0013) | `uq_banks_business_name (business_id, lower(name))` |
| `idx_vehicles_number_unique (UPPER(TRIM(vehicle_number)))` (0018) | `uq_vehicles_business_number (business_id, UPPER(TRIM(vehicle_number)))` |
| `uq_expense_categories_name (lower(name))` (0020) | `uq_expense_categories_business_name (business_id, lower(name))` |
| `users.email UNIQUE` (0001) and `uq_users_email_lower` (0019) | **Unchanged.** Login identity stays unique across the platform (§8.2). |

**Composite foreign keys.** Each business table gets `UNIQUE (business_id, id)`. Each relationship inside a business is then replaced with a composite FK, so the **database** refuses links between businesses:

| Child (columns) | → Parent | On delete (unchanged) |
|---|---|---|
| `vehicles (business_id, customer_id)` | `customers (business_id, id)` | CASCADE |
| `invoices (business_id, customer_id)` | `customers (business_id, id)` | RESTRICT |
| `invoices (business_id, vehicle_id)` | `vehicles (business_id, id)` | RESTRICT (`vehicle_id` may be NULL; a `MATCH SIMPLE` composite FK skips rows with NULL) |
| `payments (business_id, invoice_id)` | `invoices (business_id, id)` | RESTRICT |
| `expenses (business_id, category_id)` | `expense_categories (business_id, id)` | RESTRICT |
| `expense_attachments (business_id, expense_id)` | `expenses (business_id, id)` | CASCADE |

- `invoice_items` and `invoice_deductions` have no `business_id`. They are only ever read and written through their invoice (CASCADE), which is scoped.
- FKs to `users` (`expenses.created_by`, `updated_by`, `expense_attachments.uploaded_by`, `users.created_by`) stay single-column. The application checks that the user holds an active membership of the same business. The isolation tests cover this (§9.3).

**Duplicate pre-check.** 0025 starts with a DO block, the same pattern as `0018_vehicle_number_unique.sql`, that `RAISE EXCEPTION`s with the clashing values. It won't trigger on today's data, because all of it is in business 1 and already unique across the database. It protects databases restored from elsewhere.

### 5.4 Migration safety rules

- **Re-runnable:** every migration uses `IF NOT EXISTS`, `IF EXISTS` and guarded DO blocks.
- **Transactions:** sql-migrate runs each file in its own transaction (no file uses `notransaction`), and Postgres DDL is transactional. A failing file rolls back completely, and the server stops with `log.Fatalf` (`config/database.go:61-62`).
- **Down sections:** every migration has one. **Down sections for 0024–0026 refuse to run when more than one business exists**: a DO block raises an exception if `(SELECT count(*) FROM businesses) > 1`. Removing `business_id` after a second business exists would merge their data.
- **Big tables:** backfilling with `ADD COLUMN … NOT NULL DEFAULT 1` is a metadata-only change in Postgres 11 and later, so no table rewrite happens. Indexes are created in the same transaction. At current data volumes, `CONCURRENTLY` isn't needed.

### 5.5 Migration backup and recovery strategy

Migrations run automatically every time the API starts. A deployment that reaches the server therefore **migrates the production database straight away**. The strategy below makes every phase recoverable.

**A. Before any migration reaches production**
1. **Separate the migration step** (Phase 1, task 1.0): add a `-migrate-only` flag to `backend/main.go`, plus an env switch `AUTO_MIGRATE` (default `true`, keeping current behaviour). Production then runs `-migrate-only` as an explicit, observed step behind a backup, and the server starts with `AUTO_MIGRATE=false`.
2. **Rehearsal:**
   - Restore the latest production backup into a scratch database (a `_test` name, per the seed safety rule in `backend/seed/test_data.sql`).
   - Run the new binary with `-migrate-only`.
   - Run the **verification queries** (D below).
   - Run `go test ./...` against it.
   - Record how long it took.
3. **Freeze writes:** announce a short maintenance window. Phase 1 changes many tables, so this window has to happen.

**B. Backup at deploy time (every phase that adds migrations)**
1. Take a full logical backup: `pg_dump -Fc --no-owner -d <db> -f backup_<db>_<date>_pre_<migration>.dump`. Keep it for at least 30 days, off the database server.
2. Record `SELECT max(id) FROM gorp_migrations;` (sql-migrate's bookkeeping table) and the row counts of every business table (D1).
3. If the host has point-in-time recovery (PITR), note the timestamp as an extra restore point.

**C. Recovery options**

| Situation | Recovery |
|---|---|
| A migration fails mid-run | Nothing to undo for that file (the transaction rolls back). Earlier files in the same batch stay applied. Fix the problem, then rerun `-migrate-only`. If the earlier files must be undone, use the next row. |
| A Phase 1 problem found after deploy, **with only business #1** | **Roll back the binary only.** The old binary still works, because 0022–0027 only add tables and columns, `business_id` has `DEFAULT 1` (0024), `users.role` and `users.is_active` are kept (0023), and settings row values are preserved. Then fix and redeploy. No data restore is needed. |
| A Phase 1 rollback that also has to remove the schema | Run the Down sections in reverse (`sql-migrate down -limit=N` with a `dbconfig.yml`, or by applying the Down SQL by hand). This is allowed only while one business exists (guarded, §5.4). |
| Corruption or data loss | Restore the `pg_dump` from step B into a new database, check it with D, then switch `DB_NAME` and restart the previous binary. Writes made after the backup are lost; the maintenance window keeps that close to zero. |
| A problem after Phase 2+ with **several businesses** | **Fix forward only.** Restoring the pre-deploy backup would lose new businesses, and Down migrations are blocked. Hotfix the code and, if needed, add a corrective migration. |

**D. Verification queries (rehearsal and production)**
1. **Row counts** of every business table are equal before and after.
2. **Nothing missing:** `SELECT count(*) FROM <table> WHERE business_id IS NULL` returns 0 for each table.
3. **Invoice counter preserved:** `SELECT next_invoice_number, invoice_prefix FROM settings WHERE business_id = 1` equals the old row 1 values.
4. **Totals preserved:** `SELECT sum(total), sum(paid_amount) FROM invoices` and `SELECT sum(amount) FROM expenses` are unchanged.
5. **Memberships:** `SELECT count(*) FROM users u LEFT JOIN business_memberships m ON m.user_id = u.id WHERE m.id IS NULL` returns 0.
6. **Constraints in place:** the composite FKs and per-business unique indexes exist (the schema test from §9.3 also runs here).

---

## 6. Backend API implementation plan

### 6.1 New backend files

| File | Purpose |
|---|---|
| `auth/platform.go` | Platform JWT (`aud=platform`), `PlatformAuth` middleware, `PlatformLoginRateLimit`, step-up password check |
| `auth/business.go` | `BusinessContext` middleware (membership, business status, billing expiry when on, locale into the context) |
| `auth/impersonation.go` | `imp` claim handling, session checks, read-only enforcement, request audit hook |
| `auth/modules.go` | `RequireModule(key)`, and session permissions limited to enabled modules |
| `modules/registry.go` | The module catalogue and its definitions (§10.5) |
| `controllers/scope.go` | `Scoped(c, table) *gorm.DB`, `BusinessID(c)`, `Locale(c)`, `CurrentMembership(c)` |
| `common/locale.go` | Currency catalogue (code, symbol, decimals, major and minor names); `TodayIn(*time.Location)`; `import _ "time/tzdata"` so IANA zones also work on hosts without zoneinfo (Windows, Alpine) |
| `common/provision.go` | `ProvisionBusiness(tx, input) (Business, User, password, error)` |
| `common/defaults.go` | The 8 default expense categories (moved out of the 0020 data) and the default settings values |
| `controllers/platform_auth.go` | Platform login, session and password |
| `controllers/platform_dashboard.go` | Platform statistics |
| `controllers/platform_business.go` | Business CRUD and lifecycle |
| `controllers/platform_business_settings.go` | Settings, locale and logo |
| `controllers/platform_modules.go` | Module configuration |
| `controllers/platform_users.go` | Business users |
| `controllers/platform_impersonation.go` | Login-as |
| `controllers/platform_purge.go` | Export, deletion request and purge |
| `controllers/platform_audit.go` | Audit-log listing and `WriteAudit(...)` |
| `controllers/platform_billing.go` | **Optional pack:** plans, subscriptions, charges, payments |
| `controllers/business_logo.go` | `GET /users/:uid/business/logo` |
| `controllers/support_session.go` | Login-as code exchange, ending a session, history for the business |
| `models/business.go`, `membership.go`, `platform_admin.go`, `audit.go`, `impersonation.go`, `business_module.go`, `billing.go` | GORM models |
| `routers/platform.go` | All `/api/v1/platform/*` routes |
| `config/seed.go` (changed) | `SeedPlatformAdmin()` from `PLATFORM_ADMIN_NAME/EMAIL/PASSWORD`; `SeedAdmin()` also creates a membership in business #1 |

### 6.2 Platform API (`/api/v1/platform`)

**Common to every platform route:**
- `PlatformAuth`: `aud=platform`, admin active, password version matches.
- Every write calls `WriteAudit` inside the same transaction.

| Method | Path | Purpose |
|---|---|---|
| POST | `/login` | Email and password. Rate limited (5 per minute per IP plus 10 failures per account per 15 minutes). |
| GET | `/session` | Current admin |
| PATCH | `/password` | Change own password, which issues a new token |
| GET | `/dashboard` | Statistics (§10.6) |
| GET | `/businesses` | `page`, `limit`, `search`, `status` (`active`/`suspended`/`archived`/`pending_deletion`) |
| POST | `/businesses` | Create and provision. Returns the business and the admin's one-time password. |
| GET | `/businesses/:id` | Detail: business, settings summary, modules, counts, last activity, memberships |
| PATCH | `/businesses/:id/update` | Name, code, contact, address, country |
| POST | `/businesses/:id/suspend` | `{reason}`. Allowed from `active`. |
| POST | `/businesses/:id/reactivate` | `{reason}`. Allowed from `suspended`. |
| POST | `/businesses/:id/archive` | `{reason}`. Allowed from `active` or `suspended`. |
| POST | `/businesses/:id/restore` | `{reason}`. Allowed from `archived` when no deletion is pending. |
| GET\|PATCH | `/businesses/:id/settings` | Company and bank details, invoice preferences, tax labels (reuses the validation in `controllers/setting.go`) |
| PATCH | `/businesses/:id/locale` | `{currency, timezone}`. Currency is locked once data exists (§10.1). |
| PUT\|DELETE | `/businesses/:id/logo` | Multipart PNG, JPEG or WEBP, ≤ 1 MB, type checked from the file contents |
| GET\|PUT | `/businesses/:id/modules` | Read, or replace the module set with config. Dependencies are checked. |
| GET | `/businesses/:id/users` | Memberships with user details |
| POST | `/businesses/:id/users` | Add a Business Admin or Staff member (generated password, returned once) |
| PATCH | `/businesses/:id/users/:uid/status` | `{is_active, reason}`, with the last-admin guard |
| POST | `/businesses/:id/users/:uid/reset-password` | `{reason}`. Returns the new one-time password and bumps `password_changed_at`. |
| POST | `/businesses/:id/login-as` | `{target_user_id?, mode, reason, password?}` → `{code, qr_payload, expires_at}` |
| GET | `/impersonations` | Active and recent sessions |
| POST | `/impersonations/:id/end` | End a session remotely |
| POST | `/businesses/:id/export` | Streams a JSON archive of every business table (allowed in any state) |
| POST | `/businesses/:id/request-deletion` | From `archived`. `{reason, confirm_code, password}`, and an export within the last 24 h is required. |
| POST | `/businesses/:id/cancel-deletion` | `{reason}` |
| DELETE | `/businesses/:id/purge` | After `purge_after`. `{reason, confirm_code, password}`. Permanent. |
| GET | `/audit-log` | Filters: `business_id`, `action`, `admin_id`, `from`, `to`, `impersonation_id` |
| *billing (optional)* | `/plans`, `/businesses/:id/subscriptions`, `/subscriptions/:id/update`, `/businesses/:id/charges`, `/charges/:id/cancel`, `/charges/:id/payments` | Registered **only** when `SAAS_BILLING_ENABLED=true` |

### 6.3 Business-side API changes (all additive, so F11 compatible)

| Change | Detail |
|---|---|
| `POST /api/v1/login` | Also checks the membership and the business state. Suspended, archived or pending-deletion businesses get 403 with a readable message, for example "This business account is suspended. Please contact CloudHouse support." Sets `users.last_login_at`. |
| `GET /users/:uid/session` | Adds `business {id, name, code, status, currency, currency_decimals, timezone, tax_label, tax_id_label, logo_updated_at}`, `modules [keys]`, `impersonation {admin_name, mode, expires_at} \| null`, and `subscription {expires_on, days_left} \| null` (only with billing on). `role` and `permissions` keep their shape. |
| `GET /users/:uid/business/logo` | Image bytes with `ETag` and `Cache-Control: private`. Any member can call it. |
| `GET /users/:uid/support-sessions` | Business Admin only. History of login-as sessions on this business. |
| `POST /users/:uid/support-session/end` | Ends the current impersonation session. Only valid with an `imp` token. |
| `POST /api/v1/login/support` | Public and rate limited. `{code}` → `{token, user}` with an `imp` claim. |
| Every existing route | Gains `RequireModule(<key>)` from the registry. Returns 403 "This module is not enabled for your business" when the module is off. |

### 6.4 Business provisioning (one transaction)

`ProvisionBusiness` runs inside `config.DB.Transaction`. Any failure rolls everything back.

1. Validate the input (name, unique code, contact, currency in the catalogue, timezone loads, admin name and email, email not already used by any user).
2. Insert the `businesses` row (`status='active'`).
3. Insert the `settings` row: `company_name = name`; company email and phone from contact; invoice defaults (`invoice_prefix='INV'`, `invoice_include_year=true`, `invoice_padding=4`, `next_invoice_number=1`); `tax_label='VAT'`, `tax_id_label='TRN'`, or the country's defaults.
4. Insert the 8 default expense categories from `common/defaults.go`.
5. Insert `business_modules` from the registry's `default_enabled` values, overridden by the wizard's choices. Dependencies are checked.
6. Create the first Business Admin: a `users` row (bcrypt, `common.GeneratePassword`) and a `business_memberships` row (`role='admin'`).
7. *(Billing on)* insert the subscription from the chosen plan.
8. `WriteAudit("business.create", after = {business, modules, admin email})`.
9. Commit, then return the one-time password **once**. The console shows it like the existing `generated-password-sheet.tsx`.

### 6.5 Changes to existing backend files

| File | Change |
|---|---|
| `auth/auth.go` | `authenticate` reloads the membership and the business and puts them in the context. Rejects `aud=platform`. Handles the `imp` claim. `CurrentUser` stays; `CurrentMembership` and `CurrentBusiness` are added. |
| `auth/permissions.go` | Revised Staff permissions (§8.3). `PermissionsFor(role, enabledModules)`. |
| `auth/permissions_test.go` | Rewritten: asserts the boundary instead of identical roles. |
| `controllers/helper.go` | `FindActiveUser` replaced by the context. `Today()` → `TodayIn(Locale(c).Location)`. `Currencies` → `Locale(c).Currency`. `NextInvoiceNumber(tx, businessID)` and `ReleaseInvoiceNumber(tx, businessID)` lock `settings WHERE business_id = ?`. `FindVehicleOwners` is scoped by business. |
| `controllers/setting.go` | `First(&setting, 1)` at `:78`, `:93`, `:156` → `Where("business_id = ?", BusinessID(c))`. The invoice-number clash check is scoped. |
| `controllers/dashboard.go`, `dashboard_expense.go` | Every raw SQL statement gets `business_id = ?` (for joins, table-qualified). The default currency is the business currency. |
| `controllers/customer.go` | Phone duplicate checks (`:121`, `:231`) scoped. `default_currency` is the business currency. |
| `controllers/vehicle.go`, `invoice.go`, `payment.go`, `bank.go`, `expense.go`, `expense_category.go`, `expense_attachment.go` | Every query uses `Scoped`. Creates set `BusinessID` from the context only. Related records are looked up through the scope, so another business's ids return 404. Currency checks use the business currency. |
| `controllers/staff.go` | Lists and lookups go through `business_memberships` for the current business. `emailTaken` stays global (identity). Creating staff creates a user and a membership. Last-admin guard added. Deactivation sets `membership.is_active`. |
| `controllers/login.go` | Membership and business checks. The token keeps its claims; the role comes from the membership. |
| `models/*.go` | Add `BusinessID uint \`json:"-"\`` to tenant models. `Setting` drops `ID` and uses `BusinessID` as the primary key. |
| `routers/*.go` | Wrap each group in `RequireModule(key)`. `routers/route.go` registers `routers.Platform(e)` and, when billing is on, the billing routes. CORS `AllowOrigins` reads `FRONTEND_URL` and `ADMIN_WEB_URL` (`*` only when `APP_ENV=development`). |
| `config/seed.go` | Membership for the seeded admin; `SeedPlatformAdmin`. |
| `main.go` | `-migrate-only` flag and `AUTO_MIGRATE` (§5.5). Checks that `PLATFORM_ADMIN_*` is set before the first start. |
| `backend/.env.example` | New keys: `PLATFORM_ADMIN_NAME`, `PLATFORM_ADMIN_EMAIL`, `PLATFORM_ADMIN_PASSWORD`, `ADMIN_WEB_URL`, `AUTO_MIGRATE`, `SAAS_BILLING_ENABLED`, `APP_ENV`. |

### 6.6 Validation and errors

- The same hand-written style and the same envelope.
- **Status codes:** 400 for validation, 401 for auth, 403 for permission, module, suspended or read-only impersonation, 404 for missing records **or records of another business**, and 409 for conflicts (duplicate code or email, wrong lifecycle state, currency locked).
- **Lifecycle changes** go through one function, `transitionBusiness(from, to)`. Invalid transitions return 409 with a message, for example "Only archived businesses can be scheduled for deletion".
- **Locale:** the currency must be in the catalogue and `time.LoadLocation(tz)` must succeed. The currency lock is checked with an `EXISTS` query on invoices, payments and expenses.
- **Logo:** `http.DetectContentType` must be one of the three raster types, max 1 MB. Maximum size 2000×2000, checked with `image.DecodeConfig`.

---

## 7. Frontend screen and component implementation plan

### 7.1 Web console: `superadmin-web/` (new)

```
superadmin-web/
  package.json, vite.config.ts, tsconfig.json, index.html, .env.example (VITE_API_URL)
  src/
    main.tsx, App.tsx, routes.tsx
    api/        client.ts (axios, Bearer, 401 → logout), platform.ts (typed services), types.ts
    auth/       LoginPage.tsx, RequireAdmin.tsx, session.ts (sessionStorage), StepUpDialog.tsx
    layout/     Shell.tsx (sidebar: Dashboard, Businesses, Support sessions, Audit log, Plans*), TopBar.tsx
    ui/         Table, Pagination, TextField, SelectField, Switch, Modal, ConfirmWithReason, StatusPill,
                Tabs, EmptyState, Toast, OneTimePasswordDialog, ImageUpload
    features/
      dashboard/  DashboardPage.tsx, StatCards.tsx, ExpiringList.tsx*, RecentActivity.tsx
      businesses/ BusinessListPage.tsx, CreateBusinessWizard.tsx (5 steps),
                  BusinessDetailPage.tsx with tabs:
                    OverviewTab, SettingsTab (company, bank, invoice prefs, tax labels),
                    LocaleTab (currency, timezone, lock notice), BrandingTab (logo, preview),
                    ModulesTab (registry-driven toggles, dependencies, config forms),
                    UsersTab (add admin or staff, activate or deactivate, reset password),
                    SupportAccessTab (login-as, history), ActivityTab (audit for this business),
                    BillingTab*, DangerZone (suspend, archive, restore, export, request deletion, purge)
      impersonation/ LoginAsDialog.tsx (reason, mode, step-up, code and QR), SupportSessionsPage.tsx
      audit/      AuditLogPage.tsx (filters, before/after diff view)
      billing/*   PlansPage.tsx, PlanEditor.tsx, SubscriptionPanel.tsx, ChargesTable.tsx
  test/           Vitest + Testing Library
```
`*` = shown only when the server reports billing as enabled (`GET /platform/session` → `features.billing`).

**Confirmations in the danger zone, in increasing strength:**

| Action | Confirmation |
|---|---|
| Suspend or archive | A reason |
| Request deletion | A reason, the business code typed, the password, and an export that has been taken |
| Purge | The same as above again, a red "permanent" warning, and a count of the records to be deleted |

### 7.2 Mobile app changes

| File | Change |
|---|---|
| `src/core/types/auth-types.ts` | `AuthUser` gains `business`, `modules`, `impersonation` (all optional, so old saved sessions still parse) |
| `src/core/permissions.ts` | `userCan` **denies when the permissions list is missing** (`:34`). Adds `moduleOn(user, key)` and the module registry mirror. |
| `src/hooks/use-session.ts` | `useModule(key)`, `useBusiness()`, `useLocale()` |
| `app/(app)/(tabs)/_layout.tsx` | Guards become `moduleOn(...) && userCan(...)` (`:49-60`). Navigation is driven by a client registry, ready for a "More" tab. |
| Screens off the tabs (`app/(app)/staff/*`, `invoices/new`, `expenses/categories`, etc.) | Show `NoAccess` when the module is off |
| `src/features/auth/session.ts` | The cache buster becomes `"v3:" + business.id + ":" + id + ":" + email` (`:59`), so a different business always wipes the cache |
| `src/features/auth/sign-in-screen.tsx` | Readable messages for suspended, archived and deletion-pending businesses. A "Support sign-in" link with a code field and QR scan. |
| `src/ui/support-banner.tsx` (new) | A banner that can't be dismissed: "Support session · {admin} · {Read-only/Write} · ends {time} · End" |
| `src/ui/tab-shell.tsx`, `src/ui/layout.tsx` (`BackHeader`) | Render the `SupportBanner` and, optionally, the business logo |
| `src/features/settings/settings-screen.tsx` | Admin only: "Support access" history. Footer shows the business name. |
| `src/features/settings/support-access-screen.tsx` (new) and `app/(app)/settings/support-access.tsx` | The history list |
| `src/hooks/queries.ts` | `useBusinessLogo()` (ETag, cached as a data URI). The dashboard call uses the business currency (`:88`). |
| `src/features/invoices/document/invoice-html.ts` | Logo in `header()` as a data URI. Currency and tax labels from the locale (`:98`). |
| `src/core/utils/invoice-calc.ts` | Amount in words from the currency's major and minor names (`:115-120`) |
| Forms (`expense-form`, `invoice-form`, `item-sheet`, `payment-sheet`), `ui/hero.tsx` | "Amount ({currency})" |
| `src/features/dashboard/*` | Expiry warning (only with billing on) |

### 7.3 Mobile locale refactor (review point 1)

- **New module `src/core/locale.ts`:** `setLocale({currency, decimals, timezone, taxLabel, taxIdLabel})`, filled from `/session`. It falls back to AED and Asia/Dubai, so behaviour without a session is unchanged.
- **`format.ts`:** `DUBAI_OFFSET_MS` is replaced by IANA-based conversion through `Intl.DateTimeFormat(…, {timeZone})`. `todayInput()`, the "created at" formatter and the current hour use the business timezone. The money prefix uses the business currency code.
- **Other files:** `period.ts` and `settings-rules.ts` (the year in invoice numbers) use the business timezone. `api-types.ts` turns `CURRENCIES` into a type based on a string.
- **Parity fixtures** (`test/fixtures/web-cases.json`, `server-money.json`) stay AED. New cases are added for a second currency and timezone.
- **Hermes check:** Hermes `Intl` timezone support must be verified on Android and iOS release builds (§13). If it falls short, the fallback is a small bundled timezone library.

---

## 8. Authentication and role-based access-control strategy

### 8.1 Identities and token surfaces

| Identity | Table | Login | Token | Routes |
|---|---|---|---|---|
| Super Admin | `platform_admins` | `POST /api/v1/platform/login` | `aud=platform`, `admin_id`, `pwv`, 8 h | `/api/v1/platform/*` only |
| Business Admin and Staff | `users` + `business_memberships` | `POST /api/v1/login` | existing claims (`user_id`, `role`, `pwv`), 12 h | `/api/v1/users/:user_id/*` only |
| Support session | `impersonation_sessions` | `POST /api/v1/login/support` | business token + `imp=<session id>`, 60 min | business routes, limited by `mode` |

A token presented on the wrong surface gets **401**, and tests check this in both directions.

### 8.2 Email uniqueness and users in several businesses (review point 2)

**Decision: keep `users.email` unique across the platform.** One person has one login identity and one password.

**Why:**
- Login stays email plus password, with no business code to type, and the mobile sign-in screen stays the same.
- A business-scoped email would be ambiguous at login, because one email could match several accounts with different passwords.

**How access is modelled:** `users` is the identity. `business_memberships` is access: business, role, active. Today `uq_business_memberships_one_per_user` limits each user to one business.

**Path to users in several businesses** (later; no data migration needed, because every business table already carries `business_id`):
1. Drop `uq_business_memberships_one_per_user`.
2. Login: if the user has more than one active membership, return `{memberships: [...]}` without a business token, and the app shows a **business picker**. With one membership, nothing changes.
3. Add a `bid` claim to the business token. `authenticate` loads *that* membership (claim checked against the database).
4. `POST /users/:uid/session/switch-business {business_id}` issues a new token. The app wipes its cache (the cache buster already includes the business id).
5. Console: "Add existing user to business" on the Users tab.

**Known trade-offs, written down now:**
- One password is shared across that person's businesses.
- Deactivation can be per business (`membership.is_active`) or platform-wide (`users.is_active`, Super Admin only).
- Records keep `created_by = user_id`. Because `business_id` is on the row, the history is still correct.

**On purge,** memberships of the purged business are deleted, and users left with no membership are deleted too, which frees their emails (§10.3).

### 8.3 Business Admin and Staff boundaries (review point 3)

The roles stay fixed, but the permission map changes from "everyone has everything" to:

| Permission | Business Admin | Staff | Why Staff is limited |
|---|:-:|:-:|---|
| dashboard.view | ✔ | ✔ | |
| dashboard.finance | ✔ | ✘ | Shows every expense and the net position of the company |
| customer.view / create / edit | ✔ | ✔ | Day-to-day work |
| customer.delete | ✔ | ✘ | Deleting removes history |
| invoice.view / create / edit | ✔ | ✔ | Day-to-day work |
| invoice.manage (cancel, close/write-off, reopen) | ✔ | ✘ | Financial decision |
| invoice.delete | ✔ | ✘ | Affects numbering and audit |
| payment.create | ✔ | ✔ | Collecting payments |
| payment.delete | ✔ | ✘ | Financial correction |
| bank.view | ✔ | ✔ | Picking a bank on a payment |
| bank.manage | ✔ | ✘ | Master data |
| expense.create / view_own / edit (own) | ✔ | ✔ | Own expenses |
| expense.view_all | ✔ | ✘ | Other people's spending |
| expense.delete | ✔ | ✘ | Financial correction |
| expense_category.manage | ✔ | ✘ | Master data |
| staff.manage | ✔ | ✘ | User administration |
| settings.manage | ✔ | ✘ | Company identity and invoice numbering |

**Hard limits (enforced in code, not as permissions):**
- A business always keeps **at least one active Business Admin**. Deactivating or removing the last one fails with 409, from the app or the console.
- Users can't deactivate themselves or reset their own password through staff management (existing behaviour, kept).
- A Business Admin can never change **modules, locale (currency lock), lifecycle status, billing, the business logo, or anything in another business**. These exist only in the platform API.
- Staff can't list users. `GET /staff` requires `staff.manage`.
- Session permissions = role permissions ∩ permissions of **enabled modules** (§10.5).
- `GET /setting` keeps needing only `invoice.view` (read-only; needed to print invoices). Writing needs `settings.manage`.

**Rollout impact:** existing Staff in business #1 lose 11 permissions. This ships in Phase 3 with release notes, and the Business Admin is told beforehand. `auth/permissions_test.go` changes from "roles are identical" to asserting the table above.

### 8.4 Platform admin security

- **Passwords:** bcrypt and the same rules as business users (`common/password.go`).
- **Rate limiting:** per IP plus per account, with a lockout after 10 failures for 15 minutes.
- **Seeding:** the first admin comes from the `PLATFORM_ADMIN_*` env variables, created only when the table is empty, like `SeedAdmin` (`config/seed.go:13`).
- **Step-up re-authentication** (the admin re-enters their password, valid for 5 minutes) for: purge, deletion request, write-mode login-as, resetting a Business Admin's password.
- **Future:** MFA (TOTP) and platform sub-roles (support vs owner).

### 8.5 Login-as security controls (review point 5)

| Control | Rule |
|---|---|
| Who | Active platform admins only |
| Target | Business must be `active`. The target is a chosen active member, by default the first active Business Admin. |
| Reason | Required, at least 10 characters, stored on the session and in the audit log |
| Mode | `read` by default: every non-GET business request returns 403 "Support session is read-only". `write` needs step-up re-authentication and its own reason. |
| Code | 8 characters from `crypto/rand` (no ambiguous characters). Stored only as a SHA-256 hash. Valid **2 minutes**, single use (`code_used_at`), tied to admin + business + target. `POST /login/support` is rate limited. |
| Delivery | Shown in the console as text and as a QR code. The support person enters or scans it on a phone running the app. |
| Token | Business token with `imp=<session id>`, a hard **60-minute** expiry, no renewal |
| Re-check on every request | Session not ended, not expired, admin still active, business still active. Any failure gives 401 and ends the session. |
| Remote end | From the console (`/impersonations/:id/end`), from the business user's "End" button on the banner, automatically when the admin is deactivated, and when the business is suspended or archived |
| Always blocked, even in write mode | Changing the account password, resetting staff passwords, creating or deleting staff, and anything only the platform can do |
| Visible indicator | A `SupportBanner` on every screen that can't be dismissed, with the admin name, mode and end time. There is no way to hide it. |
| Visible to the business | Business Admins see every support session (who, when, why, mode, duration) under Settings → Support access |
| Audit | `impersonation.request` (console), `impersonation.start` (code exchange: IP, UA, device), **one `impersonation.request_log` row per business API call** (method, route pattern, record id, status code), `impersonation.end` (who or what ended it). All linked by `impersonation_id`. |
| Attribution | Records created during a support session keep `created_by = target user` (the schema doesn't change). The audit rows record the real actor, and the console can show "changes made during support session #N". |

---

## 9. Multi-business data isolation strategy

### 9.1 Principles

1. **The business id always comes from the server.** It comes from the membership, or from the impersonation session. It is never read from the URL, query string or body. Inputs that contain `business_id` are ignored.
2. **Another business's record gets 404, not 403**, so the response doesn't reveal whether it exists.
3. **Disabling or suspending never deletes data** (§10.3).

### 9.2 Five layers of defence

| Layer | Mechanism | What it catches |
|---|---|---|
| 1. Context | `BusinessContext` middleware sets `BusinessID` once per request | A wrong business coming from the client |
| 2. Query helper | `Scoped(c, "invoices")` returns `config.DB.Where("invoices.business_id = ?", id)`, table-qualified so joins stay safe. Raw SQL takes `business_id` as a named parameter. | Forgotten filters |
| 3. Static check | An **AST test** (`controllers/scope_ast_test.go`, using `go/ast`) walks `controllers/*.go` and fails when `config.DB` reaches a business model or table without going through `Scoped`, unless allow-listed with a comment such as `// scope:platform` | New code that skips layer 2 |
| 4. Database constraints | Composite FKs `(business_id, x_id)` and per-business unique indexes (§5.3). `business_id NOT NULL` with no default (after 0028). | Links between businesses and inserts with no business, even if application code is wrong |
| 5. Postgres RLS (Phase 7, evaluate) | `ALTER TABLE … ENABLE ROW LEVEL SECURITY` with `USING (business_id = current_setting('app.business_id')::int)`. Each request sets `SET LOCAL app.business_id` inside a transaction. | Any remaining application bug. Deferred because it means wrapping every request in a transaction and needs a separate DB role for platform and migration work. Adopted only if layers 1–4 are proven not to be enough. |

### 9.3 Automated tests for every business API and relationship (review point 4)

All tests live in `backend/routers/` (integration, `TEST_DB_NAME`) or `backend/controllers/` (unit and AST).

| Test | File (proposed) | What it asserts |
|---|---|---|
| **Route coverage** | `routers/isolation_routes_test.go` | Walks `e.Routes()`. **Every** `/api/v1/users/:user_id/*` route must have an entry in the isolation matrix, or the test fails. New routes, including future modules, can't skip isolation testing. |
| **Cross-business API matrix** | `routers/isolation_matrix_test.go` | Seeds **business A and business B**, each with a full set: admin, staff, customer, vehicle, invoice with items, deductions and payment, bank, category, expense with attachment. For each route it checks four things (below). |
| **Schema introspection** | `routers/isolation_schema_test.go` | Queries `information_schema` and `pg_indexes`. Every table with `business_id` has it NOT NULL, with no default, indexed. Every FK between two business tables is composite and includes `business_id`. Every unique index on a business table includes `business_id` (allow-list: none today). Every table except a platform allow-list (`users`, `platform_*`, `businesses`, `plans`, `gorp_migrations`) has `business_id`. New tables are checked automatically. |
| **Database constraint tests** | `routers/isolation_constraints_test.go` | Direct SQL inserts must fail with an FK violation: an invoice for A pointing at B's customer or vehicle, a payment for A on B's invoice, an expense for A in B's category, an attachment for A on B's expense, a vehicle for A under B's customer. An insert without `business_id` must fail. |
| **Users across businesses** | in the matrix | Staff of A can't be referenced as `created_by` in B. A's admin can't list, update, reset or delete B's members. Email uniqueness is still global. |
| **Concurrency** | `routers/numbering_test.go` | 20 invoices created in parallel in A and B give two gap-free sequences, each starting at its own `next_invoice_number`. |
| **Token surfaces** | `routers/platform_auth_test.go` | A platform token on business routes gets 401, and the reverse too. An `imp` token for A can't reach B. A read-mode token gets 403 on every non-GET route (driven by the route list). |
| **Module enforcement** | `routers/modules_test.go` | Driven by the route list: with module X off, every route registered by X returns 403, and the module's data is still there when it is turned back on |
| **Lifecycle** | `routers/lifecycle_test.go` | A suspended or archived business can't log in and existing tokens get 401. Data counts are unchanged after suspend, archive, restore and cancel-deletion. |
| **Mobile cache** | `test/session.test.ts` | Signing in to a user of another business wipes the persisted cache |

**What the matrix checks for each route:**

| Route type | Called as | Expected |
|---|---|---|
| Read, update or delete by id | A's admin, using **B's** id | 404, and B's row is unchanged |
| List and dashboard | A's admin | The response contains none of B's ids or amounts (checked against B's seeded values) |
| Create whose body references B's records (customer_id, vehicle_id, category_id, bank name) | A's admin | Rejected (404 or 400), and no row is written in either business |
| Any route | A's staff | Results match the role matrix (§8.3) |

These isolation tests run on every merge request in CI, through the existing backend job, which gains a Postgres service.

---

## 10. Business customisation and module management workflow

### 10.1 Per-business locale (review point 1)

| Setting | Values | Rules |
|---|---|---|
| Currency | From the `common/locale.go` catalogue: code, symbol, decimals, major and minor names. Starting list: **AED, SAR, QAR, INR, USD, EUR, GBP** (all 2-decimal). | **Locked once the business has any invoice, payment or expense** (409 "Currency can't be changed after transactions exist"). Before that, it can be changed freely. 3-decimal currencies (OMR, KWD, BHD) are deferred until money precision changes from NUMERIC(14,2) and the 2-decimal rule (D10) (§13). |
| Timezone | Any IANA name accepted by `time.LoadLocation` (tzdata embedded) | Can be changed at any time, with a warning that "today", overdue status and the invoice-number year follow the new zone from then on. Stored timestamps stay UTC. |
| Tax labels | `tax_label` (VAT, GST, Tax), `tax_id_label` (TRN, GSTIN, Tax ID) in `settings` | Printed on the invoice and shown in forms |
| Country | ISO code on `businesses` | Suggests defaults (currency, timezone, labels) in the wizard only |

**What "uses the business locale" means in practice:**
- Backend: `TodayIn(Locale(c).Location)` replaces `Today()`, the currency check uses `Locale(c).Currency`, and the dashboard groups by the business timezone wherever it groups timestamps (date columns stay as they are).
- Mobile: `src/core/locale.ts` (§7.3).

### 10.2 Customisation workflow

1. **Super Admin console**, Business detail:
   - Settings tab: company name, address, phone, email, tax id; bank details; invoice prefix, padding, year, next number (clash check scoped to the business); footer note; default payment terms.
   - Locale tab and Branding tab (logo upload with an invoice-header preview).
2. **Saving:** saved through the same validation as the app's `PATCH /setting/update` (the validation in `controllers/setting.go` is moved into a function that takes a business id, so both entry points share it). Audit: `settings.update` with before and after.
3. **Business Admin in the app:** can still edit company, bank and invoice numbering through the existing Settings screens. Can't change locale, logo, modules or lifecycle. Logo upload by the Business Admin is a possible future option.
4. **Isolation:** every setting is keyed by `business_id`, and a change in one business can't touch another (layers in §9.2; tests in §9.3).

### 10.3 Lifecycle: suspension, archive and permanent deletion (review point 6)

```
            suspend                      archive
  active ───────────────► suspended ────────────────► archived
    ▲  ◄─────────────────     │                       │   ▲
    │      reactivate         │ archive               │   │ cancel-deletion
    │                         ▼                       ▼   │
    └──────── restore ───── archived      request-deletion (export required,
                                           step-up) ──► archived + purge_after
                                                              │ (after 30 days)
                                                              ▼ purge (step-up)
                                                          [deleted permanently]
```

| State | Meaning | Logins and sessions | Data | Reversible |
|---|---|---|---|---|
| **Suspended** | Temporary hold (payment, abuse, request) | Blocked: login 403, tokens 401, support sessions ended | **Untouched** | Yes: reactivate |
| **Archived** | Business closed or no longer a customer | Blocked, and hidden from the default console lists | **Untouched.** Emails stay reserved. | Yes: restore |
| **Deletion requested** | Archived with `purge_after` = now + 30 days | Blocked | **Untouched.** Export taken. | Yes: cancel-deletion |
| **Purged** | Permanently removed | — | Deleted | **No** |

**Purge rules:**
- It is an **explicit, separate action**. There is no automatic purge job.
- **Preconditions:**
  - the business is archived;
  - `purge_after` has passed;
  - a JSON export was generated within the last 24 h;
  - step-up re-authentication;
  - the business code is typed;
  - a reason is given.
- **What it deletes,** in **one transaction**:
  1. expense attachments, expenses, categories;
  2. payments, invoice deductions and items, invoices;
  3. vehicles, customers;
  4. banks, settings, modules, support sessions;
  5. memberships, then users left with no membership;
  6. billing rows, if any;
  7. the business row.
- **What stays:** `platform_audit_log` rows, which keep `business_name` as a snapshot (`business_id` becomes NULL). The `business.purge` audit row records counts per table.
- **Suspension and archive never delete or rename anything.**

**Export:** `POST /platform/businesses/:id/export` streams a JSON document with one array per table (attachments base64-encoded) plus a manifest (counts, schema version, time created). It is audited as `business.export`.

### 10.4 Login-as workflow

1. In the console: Business → Support access → **Login as**. Choose the user (default: Business Admin), the mode (read or write), and give a reason; write mode also needs the password.
2. The console shows the 8-character code and a QR code, valid 2 minutes, and writes the `impersonation.request` audit row.
3. On a phone with the app: **Support sign-in** → scan or type the code → `POST /login/support` → app signed in with the `imp` token. The banner appears and the `impersonation.start` audit row is written.
4. Every API call is logged (`impersonation.request_log`). Read mode blocks writes.
5. The session ends after 60 minutes, or when someone presses End (in the app or the console), or automatically when the business or admin is deactivated. The `impersonation.end` row is written, and the app returns to the sign-in screen.
6. The business admin sees the session under Settings → Support access.

### 10.5 Module architecture (review point 7)

**Registry (`backend/modules/registry.go`).** One definition per module:

```go
type Module struct {
    Key            string            // "invoices"
    Name           string            // "Invoices & payments"
    Description    string
    Core           bool              // part of today's app
    DependsOn      []string          // {"customers"}
    Permissions    []string          // permissions this module owns
    StaffDefaults  []string          // which of them Staff gets (§8.3)
    DefaultEnabled bool
    Config         ConfigSchema      // typed fields with defaults and validation, stored in business_modules.config
    Register       func(g *echo.Group)  // routes; wrapped automatically with RequireModule(Key)
    Nav            NavEntry          // label, icon, order: sent in /session for mobile navigation
}
```

**How it works:**
- **Adding a module** = registry entry + its model, controller and router files + a migration. **No change** to auth, scoping, the console module screen (driven by the registry) or mobile navigation (driven by `/session`).
- **Enforcement:** every module route is wrapped with `RequireModule` automatically. Disabled → 403. Data is never deleted.
- **Dependencies** are checked on save. A module can't be enabled without its dependencies, or disabled while an enabled module depends on it.
- **Permissions:** session permissions are the union of the enabled modules' permissions, filtered by role.
- **Config:** each module declares its settings (e.g. trips: numbering prefix, require driver). They are validated on save and stored in `business_modules.config`. **Secrets** (e.g. a GPS provider key) are encrypted with an `APP_ENCRYPTION_KEY`, never stored as plain JSON.
- **Mobile:** the client registry maps module keys to tabs and screens. The tab bar has 5 slots; extra modules appear under a **More** tab.

**Catalogue:**

| Key | Status | Depends on | Notes |
|---|---|---|---|
| `dashboard` | Core | — | Finance section still needs `dashboard.finance` |
| `customers` | Core | — | Includes the **customer** vehicles (today's `vehicles` table) |
| `invoices` | Core | customers | Includes payments and banks |
| `expenses` | Core | — | Includes categories and attachments |
| `staff` | Core | — | Staff management screens |
| `settings` | Always on | — | Not switchable |
| `drivers` | Future | staff | Driver profile linked to a membership: licence number, licence expiry, documents |
| `fleet` | Future | — | **Company vehicles in a new `fleet_vehicles` table**, kept apart from customer `vehicles`: registration, type, capacity, insurance and registration expiry |
| `trips` | Future | customers, fleet, drivers | Trip or job sheet: route, dates, status. Billing link through a nullable `invoice_items.trip_id`. |
| `fuel_logs` | Future | fleet | Fuel entries per fleet vehicle. Can create an expense through `expenses.source_type/source_id`. |
| `maintenance` | Future | fleet | Service schedules and records |
| `documents` | Future | fleet, drivers | Expiry reminders for licences, insurance and permits |
| `gps` | Future | fleet | Provider integration settings in config (encrypted keys), device ids on fleet vehicles |
| `quotations` | Future | customers | Quotes that convert into invoices |
| `reports` | Future | invoices or expenses | Exports and summaries |

Every future module table follows §9: `business_id NOT NULL`, composite FKs, per-business uniques. It is picked up automatically by the schema and route-coverage tests.

### 10.6 Super Admin dashboard

`GET /platform/dashboard` returns:
- businesses in total, by status, and pending deletion;
- businesses created in the last 30 days;
- active users in total;
- logins in the last 7 days (`last_login_at`);
- active support sessions;
- the 10 most recent audit events;
- per-business rows: name, status, users, invoices this month, last activity;
- *(billing on)* subscriptions expiring within 14 days, and overdue charges.

The existing business dashboard (`GET /users/:uid/dashboard`) stays separate and unchanged, apart from scoping.

---

## 11. Impact on existing modules

| Module | Backend files touched | Behaviour change for business #1 | Mobile files | Tests to update or add |
|---|---|---|---|---|
| Auth and session | `auth/auth.go`, `controllers/login.go`, `config/seed.go` | None (memberships backfilled). Readable suspended messages. | `session.ts`, `sign-in-screen.tsx`, `auth-types.ts`, `permissions.ts` | `session.test.ts`, `routers/integration_test.go`, `platform_auth_test.go` |
| Home / dashboard | `dashboard.go`, `dashboard_expense.go` | None. Staff no longer see the finance section. | `queries.ts:88`, dashboard components | Matrix, role tests |
| Customers and vehicles | `customer.go`, `vehicle.go`, `helper.go` (`FindVehicleOwners`) | The same vehicle number or phone is allowed in **another** business. Staff can't delete customers. | Customer form currency default | Matrix, constraints |
| Invoices, payments and banks | `invoice.go`, `payment.go`, `bank.go`, `helper.go` (numbering) | Numbering per business (business #1 continues its sequence). Staff can't cancel, close, reopen, delete invoices, delete payments or manage banks. | `invoice-html.ts` (logo, labels), `invoice-calc.ts`, forms | `document.test.ts`, `numbering_test.go`, matrix |
| Expenses, categories and attachments | `expense.go`, `expense_category.go`, `expense_attachment.go` | Staff limited to their own expenses, no delete, no category management. Categories per business. | Expense form label | `expense_staff_edge_test.go` (update for the new boundary), matrix |
| Settings | `setting.go` | Per-business row. New tax label and footer fields. | `company-screen.tsx` (labels), support-access screen | Settings tests, matrix |
| Staff | `staff.go` | Uses memberships. Last-admin guard. | `staff-*` screens (show a 409 message) | Staff integration tests |
| Every route | `routers/*.go` | `RequireModule` (every module enabled for business #1) | Tab guards | `modules_test.go`, route coverage |

**API compatibility:** every response keeps its current fields and only gains new ones. Installed apps keep working. Old apps may show "AED" labels for a non-AED business, but only new businesses can be non-AED, and they will use the updated app.

---

## 12. Implementation phases and task breakdown

**Overview:**
- **Essential core:** Phases 1–5.
- **Optional SaaS pack:** Phase 6.
- **Hardening and release:** Phase 7.

### Phase 1: Tenancy foundation (backend only, essential)

**Goal:** the backend becomes multi-business internally, the existing app works unchanged against business #1, and isolation is proven by tests.

| Task | Files / structures |
|---|---|
| 1.0 Separate the migration step | `backend/main.go` (`-migrate-only`), `config/database.go` (`AUTO_MIGRATE`), `.env.example` |
| 1.1 Migrations 0022–0027 | `migrations/0022_create_businesses.sql` to `0027_currency_per_business.sql` |
| 1.2 Models | `models/business.go`, `membership.go`. `BusinessID` on tenant models. `Setting` primary key change. |
| 1.3 Business context and scoping | `auth/business.go`, `auth/auth.go`, `controllers/scope.go` |
| 1.4 Locale plumbing (defaults AED / Asia/Dubai) | `common/locale.go`, `controllers/helper.go` (`TodayIn`, currency) |
| 1.5 Refactor every controller | All files in `controllers/` (§6.5) |
| 1.6 Memberships in login, staff and seed | `controllers/login.go`, `staff.go`, `config/seed.go` |
| 1.7 Isolation test suite | AST, route coverage, matrix, schema, constraints, numbering tests (§9.3) |
| 1.8 Rehearsal and backup runbook | §5.5 |

**APIs:** no new endpoints. The behaviour of existing ones is unchanged.
**Exit criteria:** `go test ./...` passes, including isolation. The rehearsal verification queries match. The mobile app works unchanged.

### Phase 2: Platform core (essential)

**Goal:** a Super Admin can sign in to the console and create and manage businesses.

| Task | Files / structures |
|---|---|
| 2.1 Migration 0028 (platform admins, audit, drop the `DEFAULT 1`) | `migrations/0028_platform_admins_and_audit.sql` |
| 2.2 Platform auth and seed | `auth/platform.go`, `controllers/platform_auth.go`, `config/seed.go` |
| 2.3 Business CRUD and lifecycle (suspend, reactivate, archive, restore) | `controllers/platform_business.go`, `routers/platform.go` |
| 2.4 Provisioning | `common/provision.go`, `common/defaults.go` |
| 2.5 Business users | `controllers/platform_users.go` |
| 2.6 Audit | `controllers/platform_audit.go` (`WriteAudit`, list) |
| 2.7 Platform dashboard | `controllers/platform_dashboard.go` |
| 2.8 CORS | `routers/route.go` |
| 2.9 Web console skeleton and screens | `superadmin-web/`: auth, Shell, Dashboard, Businesses list, Create wizard, Detail (Overview, Users, Activity, Danger zone: suspend, archive, restore) |

**APIs:** `/platform/login|session|password|dashboard|businesses*` (except purge), `/users`, `/audit-log`.
**Exit criteria:** create → log in on the phone as the new admin → suspend → login blocked → reactivate → archive → restore, all audited.

### Phase 3: Customisation, locale, modules and roles (essential)

| Task | Files / structures |
|---|---|
| 3.1 Migration 0029 | `migrations/0029_business_modules.sql` |
| 3.2 Module registry and enforcement | `modules/registry.go`, `auth/modules.go`, `routers/*.go` |
| 3.3 Settings, locale and logo APIs | `controllers/platform_business_settings.go`, `controllers/business_logo.go`, `controllers/setting.go` (shared validation) |
| 3.4 Role boundaries | `auth/permissions.go`, `permissions_test.go`, last-admin guard in `staff.go` and `platform_users.go` |
| 3.5 Session payload | `controllers/login.go` (`GetSession`) |
| 3.6 Console | Settings, Locale, Branding and Modules tabs |
| 3.7 Mobile | `locale.ts` refactor (§7.3), module gating, deny-by-default `userCan`, logo and labels on invoices, suspended messages, cache buster v3 |

**Exit criteria:** a second business in SAR / Asia/Riyadh prints correct invoices. Disabled modules are hidden and blocked, and their data is kept. Staff boundary tests pass.

### Phase 4: Login-as (essential)

| Task | Files / structures |
|---|---|
| 4.1 Migration 0030 | `migrations/0030_impersonation_sessions.sql` |
| 4.2 Backend | `auth/impersonation.go`, `controllers/platform_impersonation.go`, `controllers/support_session.go` |
| 4.3 Console | `LoginAsDialog`, `SupportSessionsPage`, Support access tab |
| 4.4 Mobile | Support sign-in, `SupportBanner`, Support access history screen |

**Exit criteria:** every control in §8.5 is covered by an integration test, and the audit shows the complete session.

### Phase 5: Export and permanent deletion (essential)

| Task | Files / structures |
|---|---|
| 5.1 Export | `controllers/platform_purge.go` (export) |
| 5.2 Request, cancel and purge | `controllers/platform_purge.go`, step-up in `auth/platform.go` |
| 5.3 Console | Danger zone: export, request deletion, cancel, purge |

**Exit criteria:** a purge removes every row of the business (checked against a per-table count) and nothing else. Audit rows remain.

### Phase 6: SaaS subscription and billing (optional pack)

| Task | Files / structures |
|---|---|
| 6.1 Migration 0031 | `migrations/0031_saas_billing.sql` |
| 6.2 Backend | `models/billing.go`, `controllers/platform_billing.go`, expiry gate in `auth/business.go` (flag-guarded), `max_staff` check in staff and user creation |
| 6.3 Console | Plans page, Billing tab, dashboard expiry and overdue cards |
| 6.4 Mobile | Expiry banner from `session.subscription` |

**Exit criteria:** with the flag off, every core test passes and billing routes return 404. With it on, the expiry plus grace period blocks login and the data is kept.

### Phase 7: Hardening and release

| Task |
|---|
| 7.1 RLS evaluation (§9.2 layer 5): prototype on one table, measure, decide |
| 7.2 Rate limiter that works across instances (Postgres or Redis) if more than one API instance runs |
| 7.3 CSP and security headers for `superadmin-web`. Final CORS lock-down. |
| 7.4 Performance check of the dashboard and platform SQL (index review with `EXPLAIN`) |
| 7.5 CI: `superadmin-web` job (typecheck, lint, test, build). Backend job runs the integration and isolation tests with a Postgres service. `.gitlab-ci.yml` |
| 7.6 Docs: README, `.env.example`, backup and restore runbook (§5.5), Super Admin user guide |
| 7.7 Production migration rehearsal and go-live checklist (§15) |

---

## 13. Dependencies and potential risks

### 13.1 Phase dependencies

```
Phase 1 ──► Phase 2 ──► Phase 3 ──► Phase 4
                 │           └────► Phase 5
                 └────────────────► Phase 6 (optional; can be built any time after 2)
All ──► Phase 7
```

**External dependencies:**
- Hosting and an HTTPS URL for `superadmin-web` (open item, like D1 in the mobile plan).
- Production database backup access (`pg_dump`, ideally PITR).
- A mobile release for Phases 3 and 4.

### 13.2 Risks

| Risk | Impact | Mitigation |
|---|---|---|
| A missed tenant filter | Data leak between businesses | Five isolation layers; AST, route-coverage, matrix and schema tests (§9) |
| Migration failure or bad data in production | Downtime or data loss | Separate migration step, rehearsal on a restored backup, `pg_dump` before deploy, rollback-safe defaults in Phase 1, guarded Down sections (§5.5) |
| Duplicates block 0025 | Migration stops | Pre-check DO block lists the clashes. Impossible on today's data. |
| Existing Staff lose permissions | Complaints, blocked work | Release notes, the Business Admin told before Phase 3 |
| Old app versions | Module 403s or AED labels for new businesses | Additive API. New businesses use the current app. |
| Hermes `Intl` timezone support | Wrong local times for non-Dubai businesses | Verify on release builds. Fallback: a bundled timezone library. |
| 3-decimal currencies | Can't serve OMR, KWD or BHD | Deferred. Needs a money precision change (NUMERIC scale, rounding parity D10/D11). |
| BYTEA growth (attachments and logos) as businesses multiply | Database size, backup time | Monitor. Future: object storage for attachments. |
| In-memory rate limiter | Weak with several instances | Phase 7.2 |
| One password for future users in several businesses | One credential opens several businesses | Write it down; MFA later |
| No white-label mobile builds | Every business sees the CloudHouse app name and icon | Out of scope. The business logo is shown inside the app and on invoices. |
| Login-as misuse | Unauthorised access to business data | Controls in §8.5: read-only by default, step-up, 60 minutes, visible to the business, full audit |
| An accidental purge | Permanent loss | Archive first, 30-day wait, export required, step-up twice, typed code, no automatic job |

### 13.3 Missing requirements identified (to confirm before the relevant phase)

1. Purge waiting period (30 days proposed) and export format (JSON proposed).
2. Starting list of currencies (proposed in §10.1).
3. Whether a Business Admin may upload their own logo (proposed: no for now).
4. Billing details (Phase 6): plan prices, VAT on platform charges, grace days.
5. Platform admin count, and whether sub-roles are needed (proposed: one flat role now).
6. Whether to tell the business by email when a support session starts (needs SMTP, which doesn't exist yet; proposed for later).

---

## 14. Testing and validation strategy

### 14.1 Backend (Go)

| Level | Coverage |
|---|---|
| Unit | `common/locale.go` (catalogue, `TodayIn` around midnight in several zones), module registry (dependencies, config validation), lifecycle state machine (every transition, allowed and refused), provisioning input validation, token audiences, login-as code generation, hashing and expiry, role matrix (`permissions_test.go`) |
| Static | `controllers/scope_ast_test.go` (no unscoped `config.DB` on business tables) |
| Integration (`TEST_DB_NAME=cloudhouse_test go test ./...`) | Isolation suite (§9.3); platform flows (create, suspend, reactivate, archive, restore, request deletion, cancel, purge, with data counts at each step); provisioning rollback (forced failure leaves no rows); login-as (read-only, write with step-up, blocked actions, expiry, remote end, banner data in `/session`, audit completeness); role boundaries (Staff gets 403 on all 11 removed permissions; last-admin guard); locale (a SAR business: currency checks, numbering year in its timezone); billing flag off and on |
| Migration | Rehearsal on a restored copy of `cloudhouse_transport_test` and later production; verification queries (§5.5 D); Down guards refuse with two businesses |

### 14.2 Mobile (Jest)

- **Permissions:** `userCan` denies without a list; `moduleOn`; tabs hidden when the module is off (`screens.test.tsx`); `NoAccess` on screens off the tabs.
- **Locale:** formatting for AED/Dubai (parity fixtures unchanged) and SAR/Riyadh and USD/New York (DST) cases; amount in words; invoice-number preview year.
- **Invoice:** `buildInvoiceHtml` with a logo and tax labels (`test/document.test.ts`).
- **Sign-in:** suspended, archived and pending-deletion messages; support sign-in flow; `SupportBanner` shown and can't be dismissed; End button.
- **Session:** cache wiped when switching to another business (`session.test.ts`).
- **Command:** `npm run check` (typecheck, lint, test).

### 14.3 Web console (Vitest + Testing Library)

- Route guard and the 401 → logout path.
- The create wizard: validation per step and the one-time password dialog.
- `ConfirmWithReason` and `StepUpDialog`.
- The danger-zone confirmations: code typed, export required.
- Module toggles respect dependencies.
- Billing UI is absent when the flag is off.

### 14.4 Manual end-to-end checklist (staging)

1. Upgrade the existing database. Log in with existing accounts; all data is present and invoice numbering continues.
2. The console creates business B (SAR / Asia/Riyadh), and its admin logs in on a phone. B sees no data from A. An invoice prints with B's logo, currency and tax label.
3. Disable `expenses` for B. The tab disappears after a refresh, and the API returns 403. Re-enable it; the data is intact.
4. B's Staff can't delete invoices or see finance figures.
5. Login-as (read mode) on B: the banner shows, writes are refused, the audit is complete, End works, and B's admin sees the history.
6. Suspend B: the phone session locks with a message. Reactivate. Archive, then restore.
7. Archive B, export, request deletion, cancel. Request again; after `purge_after` (use a short test period), purge. B's rows are gone and A is unaffected.

---

## 15. Final implementation checklist

### Functional requirements

- [ ] 1. The Super Admin has platform-level access through a separate identity, token audience and console.
- [ ] 2. Each business operates independently (scoped data, settings, numbering, locale, modules).
- [ ] 3. Creating a business sets up its settings, default categories, modules and first admin in one transaction.
- [ ] 4. Existing business data stays unaffected when another business is created (rehearsal verification queries, isolation tests).
- [ ] 5. Customisation is done in the console with no code changes (settings, locale, logo, modules).
- [ ] 6. Disabling or suspending a business never deletes data. Only an explicit purge does.
- [ ] 7. Existing authentication and workflows keep working (business #1 regression run; the API is additive).
- [ ] 8. Customer, invoice, expense and the other modules work inside the selected business context.
- [ ] 9. New transport modules can be added through the module registry without changing core code.
- [ ] 10. Security, scalability and maintainability are covered (isolation layers, audit, rate limits, backups, CI).

### Review points (revision 2)

- [ ] R1. Currency and timezone set per business, with the currency lock and tzdata embedded.
- [ ] R2. Memberships in place, global email kept, the path to users in several businesses documented.
- [ ] R3. Revised role matrix and hard limits enforced and tested.
- [ ] R4. Route-coverage, matrix, schema, constraint and AST tests green in CI.
- [ ] R5. Login-as: hashed single-use code, read-only default, 60-minute cap, banner, business-visible history, full audit.
- [ ] R6. Suspend, archive and restore are separate from export, deletion request and purge.
- [ ] R7. Module registry with dependencies, config schema, automatic route wrapping and the future catalogue.
- [ ] R8. Billing works only behind `SAAS_BILLING_ENABLED`, and the core passes all tests with it off.

### Delivery per phase

- [ ] **Phase 1:**
  - [ ] Migrate-only flag.
  - [ ] Migrations 0022–0027.
  - [ ] Scoping across all controllers.
  - [ ] Locale plumbing.
  - [ ] Memberships.
  - [ ] Isolation suite.
  - [ ] Rehearsal done.
- [ ] **Phase 2:**
  - [ ] Migration 0028.
  - [ ] Platform auth and seed.
  - [ ] Business CRUD and lifecycle.
  - [ ] Provisioning.
  - [ ] Users.
  - [ ] Audit.
  - [ ] Dashboard.
  - [ ] CORS.
  - [ ] Console core.
- [ ] **Phase 3:**
  - [ ] Migration 0029.
  - [ ] Registry and `RequireModule`.
  - [ ] Settings, locale and logo APIs.
  - [ ] Role boundaries.
  - [ ] Session payload.
  - [ ] Console tabs.
  - [ ] Mobile locale, modules, logo and messages.
- [ ] **Phase 4:**
  - [ ] Migration 0030.
  - [ ] Login-as backend.
  - [ ] Console dialog and page.
  - [ ] Mobile support sign-in, banner and history.
- [ ] **Phase 5:**
  - [ ] Export.
  - [ ] Request and cancel deletion.
  - [ ] Purge with step-up.
  - [ ] Console danger zone.
- [ ] **Phase 6 (optional):**
  - [ ] Migration 0031.
  - [ ] Plans, subscriptions, charges and payments.
  - [ ] Expiry gate.
  - [ ] `max_staff`.
  - [ ] Console billing.
  - [ ] Mobile expiry banner.
- [ ] **Phase 7:**
  - [ ] RLS decision.
  - [ ] Rate limiter.
  - [ ] CSP.
  - [ ] Performance check.
  - [ ] CI jobs.
  - [ ] Docs and runbook.
  - [ ] Production rehearsal.

### Go-live (each phase that changes the database)

- [ ] Rehearsal on a restored production copy passed, with the verification queries matching.
- [ ] `pg_dump` taken and stored off the server, and the `gorp_migrations` max id recorded.
- [ ] Maintenance window announced. `-migrate-only` run and observed.
- [ ] Server started with `AUTO_MIGRATE=false`. Smoke test on the business app and the console.
- [ ] Rollback path for this phase confirmed (§5.5 C).

---

## 16. Implementation notes for Phases 4–6 (added 2026-12-22)

These record where the implementation differs from the plan above, and why. The sections above are left as written.

### 16.1 Migrations as built

| # | File | Phase | Notes |
|---|---|---|---|
| 0030 | `0030_impersonation_sessions.sql` | 4 | As planned. Session lifecycle checks; the code is stored only as a keyed hash. |
| 0031 | `0031_business_exports_deletions.sql` | 5 | **New** (the plan needed no Phase 5 migration). `business_exports` and `business_deletions`: the export jobs and the deletion record, both kept after a purge with `business_id` cleared. |
| 0032 | `0032_saas_billing.sql` | 6 | Was planned as 0031. `plans`, `business_subscriptions`, `business_subscription_history`, `business_charges`, `business_payments`. **No subscription is created for business #1**: a business without one is never limited. |

Down sections: 0030 drops the audit FK and the table; 0031 drops both tables and clears `businesses.deletion_requested_at/purge_after`; 0032 drops the billing tables. Each was rehearsed up → down → up on a restored copy of the development dump in `cloudhouse_rehearsal_test`.

### 16.2 Login-as (Phase 4)

- The code is stored as an HMAC-SHA256 keyed with the server secret (not plain SHA-256), so a database leak alone does not allow guessing the 8-character codes offline.
- No QR code: the code is typed on the app's sign-in screen ("Support sign-in").
- Any active member can be the target (default: the first active admin); a member whose email is also a platform admin's is refused.
- Refused even in write mode: own password change, staff create/update/reset password/delete. Locale is not reachable by business users at all.
- Every request in a support session is audited after it runs (method, route pattern, status, record id); refusals are `impersonation.denied`.

### 16.3 Export and permanent deletion (Phase 5)

The plan's `POST /export` (direct JSON download) and `DELETE /businesses/:id/purge` are replaced, because the requirements ask for background execution and no irreversible deletion inside a request:

- `POST /businesses/:id/export` queues an export; the maintenance worker (in the API process, every minute) builds a ZIP in `EXPORT_DIR`: `manifest.json`, `data/*.json` and `csv/*.csv` for every table (ids kept), `files/attachments/*`, `files/logo.*`. Passwords, support code hashes, IP addresses and user agents are excluded; CSV cells starting with `= + - @` are prefixed with `'`.
- Download only via `GET /exports/:id/download` (platform token, `Cache-Control: no-store`, audited). Archives expire after 7 days; the worker removes them and any unreferenced archive file.
- Deletion: `POST /businesses/:id/deletion` (archived business, completed export, reason, typed code, password) → scheduled 30 days ahead; `POST …/deletion/cancel`; after the wait `POST …/deletion/confirm` (password, typed code, an export completed in the last 24 hours that has been downloaded) → the worker purges in one transaction. Retries are safe (atomic claims, a business already gone counts as done, stale "running" rows go back to the queue, 3 attempts then "failed" with an audit row).
- The purge deletes the business's rows, its memberships, users who belonged only to it, its billing rows and its export files; it keeps the platform audit log (with `before`/`after` snapshots removed), the export and deletion records, and support sessions with the member's name and email removed.
- The plan said "no automatic purge job". There is still no purge without an explicit confirmation after the waiting period; the worker only carries out confirmed deletions.

### 16.4 Optional billing (Phase 6)

- `SAAS_BILLING_ENABLED=true` turns it on. Off: no gate, no limits, the billing API answers 404, and the console hides Plans and the Billing tab (it reads `features.billing` from `/platform/session`).
- Statuses: `trial`, `active`, `past_due` (works, the app shows a payment reminder), `suspended` and `cancelled` (cannot sign in; separate from the business's own active/suspended/archived status). The worker moves trial/active past the period end to past_due, and past_due beyond the grace days to suspended (UTC dates).
- Deviation from §10 ("plans may only suggest defaults"): while billing is on, a plan **limits** the modules a business can use (effective modules = the business's own choice ∩ the plan's modules; core modules always on). The business's own choice and its data are untouched, so switching plans or turning billing off restores access.
- `max_staff` is enforced when a user is added or reactivated (app and console).
- No payment provider: platform admins add charges and record money already received (bank transfer, cash, cheque, other). No card or account data is stored.

### 16.5 Production hardening done with these phases

- CORS never allows `*`: with neither `FRONTEND_URL` nor `ADMIN_WEB_URL` set, only localhost development origins are allowed (warning printed); wildcard entries are ignored.
- Client address: forwarded headers are trusted only from `TRUSTED_PROXIES`; otherwise the connection address is used (previously any client could set `X-Forwarded-For` to get round rate limits and to choose the address recorded in the audit log).
- Request bodies are capped globally at the largest legitimate request (an expense with 5 attachments, 26 MB) and at about 1 MB for logo uploads.
- Console CSP `connect-src` is limited at build time to the console and the `VITE_API_URL` origin.

### 16.6 Runbook additions (0030–0032)

1. Back up, rehearse on a restored copy, then run `-migrate-only` as in §5.5 and the go-live checklist.
2. Set `EXPORT_DIR` to private storage outside any web root, readable only by the API's service account, with room for the largest export; include it in backups only if exports must survive a restore (they expire after 7 days).
3. Run **one** API instance with the maintenance worker, or accept that several instances share the work safely (claims use `FOR UPDATE SKIP LOCKED`); the in-memory rate limiter is still per instance.
4. Leave `SAAS_BILLING_ENABLED` unset until plans exist and every business that should be billed has a subscription.
