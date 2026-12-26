# Cloudhouse Transport: Mobile Implementation Plan

| | |
|---|---|
| Status | **Approved on 15 December 2026 with the recommended decisions. Version 1 is written. Differences from the web app: [src/core/PARITY.md](src/core/PARITY.md).** |
| Mobile repository | `cloudhouse-transport` (this one) |
| Reference project | `billing-app`, commit `e09d0cb`, read-only |
| Prepared | 15 December 2026 |
| Basis | Source code review of the Go backend, SQL migrations and React frontend, plus a calculation comparison (section 5.1) and a package trial (section 18). The web app was not run and nothing has been tested on a phone. |

## Contents

1. [Summary and decisions needed](#1-summary-and-decisions-needed)
2. [Existing application analysis](#2-existing-application-analysis)
3. [Module and feature inventory](#3-module-and-feature-inventory)
4. [User roles and permissions](#4-user-roles-and-permissions)
5. [Business rules to preserve](#5-business-rules-to-preserve)
6. [API integration mapping](#6-api-integration-mapping)
7. [Reuse strategy](#7-reuse-strategy)
8. [Mobile architecture](#8-mobile-architecture)
9. [Folder structure](#9-folder-structure)
10. [Navigation and authentication flow](#10-navigation-and-authentication-flow)
11. [Screen-by-screen plan](#11-screen-by-screen-plan)
12. [UI/UX adaptation](#12-uiux-adaptation)
13. [Device features and third-party integrations](#13-device-features-and-third-party-integrations)
14. [Offline and unreliable networks](#14-offline-and-unreliable-networks)
15. [Security](#15-security)
16. [Testing strategy](#16-testing-strategy)
17. [Development phases and checklist](#17-development-phases-and-checklist)
18. [Dependencies](#18-dependencies)
19. [Risks](#19-risks)
20. [Assumptions and open information](#20-assumptions-and-open-information)
21. [Definition of done](#21-definition-of-done)

---

## 1. Summary and decisions needed

**Recommendation:** build one React Native app with Expo (SDK 58, TypeScript, Expo Router) for Android and iOS. It uses the existing Go API as it stands. Nothing found in the web app argues against Expo, and **version 1 needs no backend code change**.

- The bottom tabs match the web sidebar: Dashboard, Customers, Invoices, Expenses, Settings.
- TypeScript types, API services, validation and invoice calculations are copied from the web app with small changes. Screens are rebuilt natively.
- The server remains the authority for totals, invoice numbers, statuses and permissions.
- The invoice PDF is the one part that cannot be ported directly. The web version captures the browser page, so mobile needs an HTML template that reproduces the same document. The result is equivalent, not pixel-identical (D8).

### Decisions needed

Each has a default that applies if the plan is approved without comment.

| # | Question | Default | Needed by |
|---|---|---|---|
| D1 | What is the public HTTPS address of the API? The web app contains only a placeholder (`api.seamens-transport.example`). A separate test server is also needed. | Develop against a local backend on the same Wi-Fi | Phase 8 |
| D2 | How will the app be distributed: public stores, or private to the company? iOS needs a paid Apple Developer account either way, and **already for the first iPhone trials**. | Private testing channels first (Google Play internal testing, TestFlight) | Apple account: Phase 0. Channel: Phase 8 |
| D3 | Should mobile let users delete a payment? The API supports it and the README mentions it, but **no web screen offers it**. | Leave out, to match the web app | Phase 4 |
| D4 | Should there be push notifications, such as overdue invoices? The web app has none, and they need new backend work. | Not in version 1 | After v1 |
| D5 | Is signing in again every 12 hours acceptable? The server issues 12-hour sessions with no renewal. | Keep, to match the web app | Phase 1 |
| D6 | Which logo and icon should be used? The product is "Cloudhouse Transport", but the existing logos say "Seamens Transport". | App name "Cloudhouse Transport" with a temporary text logo. Invoices keep printing the company name from Settings. | Phase 8 |
| D7 | What is the permanent app ID (for example `com.company.app`)? It cannot change after publishing. | Temporary development ID | Phase 8 |
| D8 | Is one invoice layout acceptable for PDF, share and print? The web's shared PDF is a photograph of the page and differs slightly from its printout, so mobile cannot match both. | Use the web's **print** layout everywhere: same content and structure, sharp text, small differences in spacing and line breaks | Phase 0 |
| D9 | May recently viewed business data be kept, encrypted, on the phone for offline reading? The web app keeps none. | Yes, readable only until the 12-hour session ends, and erased at sign-out | Phase 1 |
| D10 | Should mobile limit invoice quantity, price, discount and deductions to 2 decimals? The web accepts more, but the server stores only 2, so editing such an invoice can change its total (F12). | Yes, limit to 2 decimals | Phase 4 |
| D11 | Should mobile round exactly like the server? The web is sometimes 0.01 different (F13), so a few VAT lines would differ between the web and mobile versions of the same invoice. | Yes, match the server | Phase 1 |
| D12 | Should the backend later gain protection against duplicate payments, invoices and expenses (section 14.3)? This changes `billing-app`. | Not in version 1; decide separately | After v1 |

## 2. Existing application analysis

### 2.1 Architecture

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, TypeScript, Redux Toolkit, React Router 6, Axios, custom CSS (no UI library) |
| PDF | `html2canvas` and `jsPDF` in the browser, plus browser printing |
| Backend | Go, Echo v4, GORM, `shopspring/decimal` |
| Database | PostgreSQL, 21 SQL migrations applied at startup |
| Authentication | JWT (HS256), 12-hour expiry, bcrypt passwords |
| File storage | Expense attachments stored in PostgreSQL |
| External services | None: no email, SMS, payment gateway, push, analytics or real-time connection |

The API sits under `/api/v1`. Responses have the form `{ success, data | message | error }`. **Paginated lists return the page object in `message`, not `data`.**

### 2.2 Database

| Table | Purpose | Important constraints |
|---|---|---|
| `users` | Admin and staff | Email unique ignoring case; `password_changed_at` invalidates old sessions |
| `customers` | Customers | Currency fixed to AED. Phone uniqueness is checked by the application, not the database |
| `vehicles` | Customer vehicles | Number unique across all customers; cannot be deleted while used by an invoice |
| `invoices` | Invoice header and stored totals | Unique number; due date optional, on or after issue date; both period dates or neither |
| `invoice_items` | Invoice lines | `amount` is the taxable value after discount |
| `invoice_deductions` | Amounts subtracted after VAT | Amount above 0 |
| `payments` | Payments received | Amount above 0; bank stored by name |
| `banks` | Saved bank names | Unique ignoring case |
| `settings` | Numbering, company and bank details | Single row |
| `expense_categories` | Expense categories | Unique ignoring case; cannot be deleted while in use |
| `expenses` | Money spent | Amount above 0; records who created and last edited it |
| `expense_attachments` | Receipts and bills | PDF, JPG, PNG or WEBP |

### 2.3 Findings that affect mobile

| # | Finding | Effect on the plan |
|---|---|---|
| F1 | The web production API address is a placeholder | Decision D1 |
| F2 | PDF creation depends on the browser page | New HTML template (section 13.1) |
| F3 | Sessions last 12 hours with no renewal | Sign in again over the open form, so typed work is kept (section 10.2); decision D5 |
| F4 | Create requests have no protection against duplicates. If a reply is lost, a retry can record a second payment, invoice or expense | Never retry writes automatically; verify first (section 14.3) |
| F5 | Login is limited per IP address: 5 quick attempts, then one every 5 seconds | People on one mobile network or office connection may share the limit. Show the server's message |
| F6 | iPhone photos may be HEIC, which the server rejects | Convert photos to JPEG before upload |
| F7 | The server checks some limits in bytes: the cancel reason and close note allow 200 bytes, while the web form allows 200 characters | Arabic text can be refused below 200 characters. Show the server error and keep the text |
| F8 | The web `userCan` function ignores the permission list and allows any signed-in user | See section 4.2 |
| F9 | Some API features have no web screen: delete payment, filter expenses by creator, expense time series, invoice currency and date filters | Not added; D3 covers payments |
| F10 | `/invoices?customer_id=` works, but nothing in the web app links to it | Support it as an optional route parameter |
| F11 | The API has no version check for older apps | Keep API changes backward compatible once mobile is released |
| F12 | The server calculates a line from the full quantity and price but stores both rounded to 2 decimals. Example: 1.125 × 100 saves as 112.50; opening and saving it again gives 113.00 | Decision D10 |
| F13 | The web calculates with ordinary floating-point numbers, the server with exact decimals. Example: 5% VAT on 43.50 is 2.18 on the server but 2.17 in the web form and in the VAT column of the web invoice. Saved totals are always the server's | Decision D11. The web display is an existing fault, reported here but not changed |
| F14 | A cancelled or closed invoice that has payments offers no "View payment details" on the web | Same on mobile |
| F15 | The database's unique rules for vehicle numbers and staff emails are skipped if duplicates already existed when the migration ran | The server's own check still applies; show its message |
| F16 | Several responses are incomplete (section 6.2) | Reload after every change instead of reusing the reply |

## 3. Module and feature inventory

| Module | Features |
|---|---|
| **Authentication** | Email and password sign-in, session restore and refresh, automatic sign-out on an invalid session, sign out, change own password |
| **Dashboard** | 4 invoice KPIs, billed vs received (6 months), payment mode split, 5 recent invoices, 5 recent payments. Financial overview with period filter: 4 KPIs, received vs expenses, expenses by category, 5 recent expenses, expenses by mode |
| **Customers** | List, search, status filter, pagination, add (with vehicles), edit, activate/deactivate, delete, detail with contact data, vehicles and invoices |
| **Vehicles** | Add several at once, edit, delete, duplicate check before saving |
| **Invoices** | List, search, status filter (All plus 6 statuses), pagination, create (customer, vehicle, VAT choice, form), edit, view document, cancel, close, reopen, delete, print, PDF, share |
| **Payments** | Full or partial payment, optional bank, optional close after payment, payment history with running balance |
| **Banks** | Choose, add and delete from within the payment and expense forms |
| **Expenses** | List, search, period/category/mode filters, summary bar, add, edit, delete, detail, up to 5 attachments, open or download attachments |
| **Expense categories** | Add (also from the expense form), rename, activate/deactivate, delete when unused |
| **Settings** | Invoice numbering with preview, change password, company and bank details |
| **Staff** | List with status filter, add with one-time generated password, edit, activate/deactivate, reset password, delete |

## 4. User roles and permissions

### 4.1 Roles

| Role in database | Shown as | Access |
|---|---|---|
| `admin` | Admin | Everything |
| `mechanic` | Staff | Everything, identical to admin |

Inactive accounts and any other role cannot sign in. Customers have no login. The server defines 23 permissions:

- **Dashboard:** `dashboard.view`, `dashboard.finance`
- **Customers and vehicles:** `customer.view`, `.create`, `.edit`, `.delete`
- **Invoices:** `invoice.view`, `.create`, `.edit`, `.manage` (cancel, close, reopen), `.delete`
- **Payments and banks:** `payment.create`, `payment.delete`, `bank.view`, `bank.manage`
- **Expenses:** `expense.create`, `.view_all`, `.view_own`, `.edit`, `.delete`, `expense_category.manage`
- **Administration:** `staff.manage`, `settings.manage`

### 4.2 Mobile handling

The app will check the permission list sent by the server, and refresh it whenever the app opens. Today this gives the same result as the web app, because both roles hold every permission. If roles are separated later, mobile will follow without an update. If a session has no list at all, the app allows access and lets the server decide, as the web app does.

### 4.3 Account restrictions that still apply

- The admin account appears in the staff list but cannot be edited, deactivated, reset or deleted there.
- Nobody can deactivate, delete or reset the password of their own account in the staff list.
- Staff who recorded expenses or attached files can only be deactivated.

## 5. Business rules to preserve

The mobile app checks these for quick feedback. The server checks them again.

### 5.1 Invoice calculation

```
line taxable   = round2(quantity × unit price × (100 − discount %) / 100)
line VAT       = round2(line taxable × VAT % / 100)
subtotal       = sum of line taxable
VAT total      = sum of line VAT
deductions     = sum of deduction amounts
invoice total  = subtotal + VAT total − deductions
```

- Rounding is to 2 decimals, half away from zero, per line. Mobile calculates with whole-number (integer) arithmetic to match the server exactly (D11); the web's `round2` is **not** copied.
- A preview calculation in the app is necessary, because the API has no route that calculates without saving. The web does the same.
- VAT is 5% or 0% per line. With "VAT not included", every line is 0%. Switching VAT on resets every line to 5%; switching it off resets them to 0%.
- Quantity must be above 0. A negative unit price is allowed and acts as a deduction line. Discount is 0 to 100%.
- Subtotal plus VAT must be above 0, and deductions must be less than that amount.
- When some lines carry VAT, the VAT amount of a 0% line reads "Not included".
- After saving, always display the server's totals.

*Checked in review:* the web formula was compared with a model of the server's decimal rules. For 5% VAT on every amount from 0.01 to 10,000.00, 2,279 of 1,000,000 results (0.23%) differed, each by 0.01. Random discounted lines also differed in under 3% of cases.

*Example:* 3 × 19.99 with 10% discount and 5% VAT gives taxable 53.97, VAT 2.70 and gross 56.67. A deduction of 6.67 gives AED 50.00, "AED Fifty Only".

### 5.2 Invoice form

- Customer, vehicle and VAT choice are mandatory before the form opens. Only active customers are offered.
- Customer and vehicle cannot be changed in the form. The VAT switch appears only when editing.
- The due date is optional and never filled in automatically. Without one the invoice reads "Invoice on due", is never overdue, and payments are recorded as usual. Moving the issue date past the due date moves the due date too; the period dates behave the same way.
- A line with no description and no price is ignored. A price without a description is an error.
- Limits: reference 100 characters, attention and project 150, payment terms 200, deduction description 200.
- Older invoices may have no vehicle and stay editable (`vehicle_id: 0`).

### 5.3 Invoice status and actions

| Status | Meaning |
|---|---|
| Unpaid / Partially paid / Paid | Derived by the server from payments |
| Overdue | Unpaid or partial and past the due date, in Dubai time. A display state, not a stored status. A part-paid one reads "Overdue · partial" |
| Cancelled | Kept on record, excluded from totals and balances |
| Closed | Remaining balance written off |

| Action | Available when |
|---|---|
| Edit | Unpaid |
| Record payment | Not cancelled or closed, and balance above 0 |
| View payment details | Partially paid or paid |
| Close | Has a payment and a remaining balance, not locked |
| Cancel | Not cancelled or closed |
| Reopen | Cancelled or closed |
| Share | Not cancelled |
| Print / save PDF | Always. A cancelled invoice prints a "CANCELLED" watermark |
| Delete | Always, with confirmation. Its payments are deleted too |

Deleting the latest invoice releases its number, so the app must never predict or cache invoice numbers.

### 5.4 Payments

- **Full** uses the exact balance and locks the amount. **Partial** must be a whole number, unless it equals the exact balance.
- The amount cannot exceed the balance. The date cannot be in the future or before the invoice date.
- Modes are Cash, UPI, Card and Bank Transfer (the default). A bank is optional for all except Cash.
- "Close invoice" is offered only for a partial payment that leaves a balance. Payment and close are two requests. If only the second fails, the message must say the payment **was** recorded.

### 5.5 Expenses

- Date from 1 January 2000 to today. Amount above 0, at most 2 decimals, up to 999,999,999,999.99.
- Category and description (200 characters) are required. Reference allows 100 characters and notes 500.
- Up to 5 attachments, 5 MB each, PDF/JPG/PNG/WEBP. The server checks the file contents.
- An inactive category or a deleted bank stays valid on an expense that already uses it.
- The default filter is "This month". Weeks start on Monday.
- A user who may only see their own expenses (possible in the server, not used today) must not request the summary, which returns 403. The web's note "You are seeing the expenses you recorded." is shown instead and "Recorded by" is hidden.

### 5.6 Customers, staff and settings

- Customer: name and 10-digit phone are required, and the phone must be unique. Country is UAE, or "Other" with a name.
- A customer with invoices cannot be deleted, only made inactive.
- Vehicle: number required, up to 30 characters, saved in capitals. Type 50, model 100, at most 50 vehicles per request.
- Staff: name, valid email and 10-digit phone are required.
- Password: at least 8 characters, at most 72 bytes, with a letter and a number, and different from the email address.
- Numbering: prefix of up to 10 letters or digits, 3 to 8 digits in the web form, next number from 1 to 999,999,999 and not already used.
- Company details limits: name 120 (required), address 250, phone 150, email 120, TRN 30.
- Bank details limits: bank 100, account holder 120, account number 40, IBAN 40, branch 100, SWIFT 20.
- Other limits: staff name 100, expense category 60, saved bank name 100, "Other" country name 60.

**Search** covers: customers by name, company, phone or email; invoices by number, customer name, company or vehicle number; expenses by description, reference or notes. Typing waits 400 ms before searching; clearing the box applies at once.

### 5.7 Dashboard

- The period filter starts at "All time".
- Invoice KPIs and charts are all-time or last 6 months. The period filter affects **only** the financial overview, and "Today" and "This month" there ignore it.
- Net balance = payments received − expenses, by payment and expense date. Cancelled invoices are excluded.

### 5.8 Dates

Every "today" comparison uses Dubai time (UTC+4, no daylight saving), not the phone's time zone. Dates remain plain `YYYY-MM-DD` text throughout the app.

## 6. API integration mapping

### 6.1 Routes

All 45 existing routes are listed. Paths are relative to `/api/v1`, and `{u}` means `/users/:user_id`, which must match the signed-in user.

| Method | Path | Mobile use |
|---|---|---|
| POST | `/login` | Sign in |
| GET | `{u}/session` | App start and return to foreground |
| PATCH | `{u}/password` | Change password; store the new token returned |
| GET | `{u}/dashboard` | Dashboard |
| GET | `{u}/customer` | Customer list; invoice customer picker |
| POST | `{u}/customer` | Add customer |
| GET | `{u}/customer/:id` | Customer detail |
| PATCH | `{u}/customer/:id/update` | Edit; activate/deactivate (full record required) |
| DELETE | `{u}/customer/:id/delete` | Delete customer |
| POST | `{u}/vehicle/check` | Duplicate check before saving |
| GET | `{u}/customer/:customer_id/vehicle` | Vehicle list; invoice vehicle picker |
| POST | `{u}/customer/:customer_id/vehicle` | Add vehicles |
| PATCH | `{u}/customer/:customer_id/vehicle/:id/update` | Edit vehicle |
| DELETE | `{u}/customer/:customer_id/vehicle/:id/delete` | Delete vehicle |
| GET | `{u}/invoice` | Invoice list; customer's invoices |
| POST | `{u}/invoice` | Create invoice |
| GET | `{u}/invoice/:id` | Invoice detail; payment history |
| PATCH | `{u}/invoice/:id/update` | Edit invoice |
| PATCH | `{u}/invoice/:id/cancel` | Cancel |
| PATCH | `{u}/invoice/:id/close` | Close |
| PATCH | `{u}/invoice/:id/reopen` | Reopen |
| DELETE | `{u}/invoice/:id/delete` | Delete invoice |
| POST | `{u}/invoice/:invoice_id/payment` | Record payment |
| DELETE | `{u}/payment/:id/delete` | **Not used** (D3) |
| GET | `{u}/bank` | Bank picker |
| POST | `{u}/bank` | Add bank |
| DELETE | `{u}/bank/:id/delete` | Delete bank |
| GET | `{u}/setting` | Settings; invoice form and document |
| PATCH | `{u}/setting/update` | Save numbering or company details |
| GET | `{u}/staff` | Staff list |
| POST | `{u}/staff` | Add staff; returns the password once |
| PATCH | `{u}/staff/:id/update` | Edit; activate/deactivate |
| PATCH | `{u}/staff/:id/reset-password` | Reset password |
| DELETE | `{u}/staff/:id/delete` | Delete staff |
| GET | `{u}/expense` | Expense list |
| POST | `{u}/expense` | Add expense (JSON, or multipart with files) |
| GET | `{u}/expense/summary` | Summary bar |
| GET | `{u}/expense/:id` | Expense detail with attachments |
| PATCH | `{u}/expense/:id/update` | Edit expense and attachments |
| DELETE | `{u}/expense/:id/delete` | Delete expense |
| GET | `{u}/expense/:id/attachment/:attachment_id` | Open or save a file |
| GET | `{u}/expense-category` | Category picker, filter and manager |
| POST | `{u}/expense-category` | Add category |
| PATCH | `{u}/expense-category/:id/update` | Rename; activate/deactivate |
| DELETE | `{u}/expense-category/:id/delete` | Delete category |

### 6.2 Requests and responses

**List parameters**

| Route | Parameters |
|---|---|
| Customers | `page`, `limit`, `search`, `is_active` |
| Vehicles | `page`, `limit`, `search` |
| Invoices | `page`, `limit`, `search`, `status`, `customer_id`; also `currency`, `from_date`, `to_date` (unused by the web) |
| Expenses | `page`, `limit`, `search`, `category_id`, `mode`, `from_date`, `to_date`; also `created_by` (unused by the web) |
| Expense summary | The expense filters without paging; also `group` = day, week or month (unused by the web) |
| Dashboard | `from_date`, `to_date`, `currency` |
| Expense categories | `active=true` for active ones only |
| Attachment | `download=1` to download instead of view |

**Request bodies** (JSON)

| Request | Fields |
|---|---|
| Login | `email`, `password` |
| Change password | `current_password`, `new_password`, `confirm_password` |
| Customer | `name`, `company`, `phone`, `email`, `address`, `country`, `tax_id`, `default_currency`, `notes`, `is_active`; `vehicles[]` when adding |
| Add vehicles | `vehicles[]` of `vehicle_number`, `vehicle_type`, `model`. Editing sends one such object |
| Vehicle check | `numbers[]`, `customer_id`, `exclude_vehicle_id`. Returns `vehicle_number` and `message` for each conflict |
| Invoice | `customer_id`, `vehicle_id`, `currency`, `issue_date`, `due_date`, `period_from`, `period_to`, `ref_number`, `attention`, `project_name`, `payment_terms`, `notes`; `items[]` of `description`, `quantity`, `unit_price`, `discount_percent`, `tax_percent`; `deductions[]` of `description`, `amount` |
| Cancel / close invoice | `reason` / `note`. Reopen has no fields |
| Payment | `amount`, `paid_on`, `mode`, `bank_name`, `reference`, `notes` |
| Bank | `name` |
| Settings (send only changed group) | `invoice_prefix`, `invoice_include_year`, `invoice_padding`, `next_invoice_number`; or `company_name`, `company_address`, `company_phone`, `company_email`, `company_trn`, `bank_name`, `bank_account_name`, `bank_account_no`, `bank_iban`, `bank_branch`, `bank_swift` |
| Staff | `name`, `email`, `phone`, `address`, `city`, `postal_code`, `state`, `country`, `is_active` |
| Reset staff password | `password` |
| Expense | `expense_date`, `category_id`, `description`, `amount`, `mode`, `bank_name`, `reference`, `notes`, `remove_attachment_ids[]` |
| Expense category | `name`, `is_active` |

**Response structures**

- Standard replies use `data`. Paginated lists use `message: { page, limit, total, total_pages, data }`. Staff, banks and categories are plain lists in `data`.
- Login: `data: { token, user }`, where `user` includes `permissions[]`. Change password: `data.token`. Add staff: `data: { staff, password }`. Expense summary: `data: { summary, group, series }`.
- Dates arrive as timestamps (`2026-12-15T00:00:00Z`). Use the first 10 characters and never convert the time zone.
- Money arrives as JSON numbers.
- Invoice lists leave `items`, `deductions` and `payments` empty; load the single invoice for these. Recent invoices on the dashboard have no vehicle.
- Replies to changes can be incomplete: a saved customer has no outstanding balance, an edited category has no usage count, and a saved invoice has no payments. **Always reload after a change.**
- Dashboard `expenses` is empty for a user without `dashboard.finance`.
- Errors from outside the application code (unknown route, proxy failure, oversized upload) have no `error` field and may be HTML. Show a general message.

**Integration details**

- `page` starts at 1 and `limit` is capped at 100. Both must be above 0, or the API returns every row. The customer detail page relies on this to load all of a customer's invoices.
- Multipart expense requests put the JSON in `payload` and each file in `files`. Removed attachments go in `remove_attachment_ids`. Uploads and file downloads use a 5-minute timeout, other requests 30 seconds.
- Attachments need the `Authorization` header, so they cannot be opened as plain links.

| Response | Mobile behaviour |
|---|---|
| 400, 404, 409 | Show the server's `error` text and keep the form contents |
| 401 (not from login) | Ask the user to sign in again, keeping any open form (section 10.2) |
| 403 | Show the message and refresh the session |
| 429 | Show the server's "wait a minute" message |
| No response | Offline message for reads; section 14.3 for writes |

## 7. Reuse strategy

| Category | Web source (`frontend/src`) | Change needed |
|---|---|---|
| **Copy almost as is** | `common/types/*`, `common/services/*`, `common/utils/` (`invoice-calc` except its rounding and multiplication, `invoice-vat`, `invoice-balance`, `period`, `password`, `vehicle`, `query`), `auth-types`, `dashboard-types`, dashboard `palette.ts` | Import paths; file parameters use a local file reference instead of the browser `File` |
| **Adapt** | `httpClient`, `storage`, `authSlice`, `format`, `validation`, `use-permission`, `attachments.ts`, WhatsApp number and message builders in `ShareInvoiceModal` | Replace browser storage, page redirects, DOM focus and downloads. Use fixed Dubai offset and fixed number formatting instead of relying on each phone's locale support |
| **Port the drawing logic** | Bar and donut charts, date picker, icons | Same geometry using `react-native-svg` and native views |
| **Rebuild** | Pages, forms, tables, modals, menus, navigation, CSS | Native screens (section 11) |
| **Reuse as a template** | `InvoiceSheet`, `BankDetails`, `CompanyPhone`, `invoice-layout`, `.tpl` and print CSS | Converted to an HTML string (section 13.1) |
| **Reuse without change** | Entire Go backend and database | None |

The repositories are separate, so shared logic is copied rather than linked. `src/core/PARITY.md` will record the source file and commit of every copied file, and shared test cases will catch differences. The test cases are generated once by a local script that reads `billing-app` at the recorded commit, and their results are saved in this repository, so automated tests never need the other project. When a rule changes in `billing-app`, its mobile copy must be updated too.

## 8. Mobile architecture

```
 Screens (Expo Router)        app/
        │
 Feature components + hooks   src/features/*
        │
   ┌────┴──────────────┐
 TanStack Query       Redux Toolkit
 server data, cache   session, list filters
   └────┬──────────────┘
 API services (Axios)         src/core/services
        │  HTTPS + JWT
 Existing Go API ── PostgreSQL
```

| Area | Choice | Reason |
|---|---|---|
| Framework | Expo SDK 58, React Native 0.88, TypeScript strict | Requested platform and current stable SDK. Cloud builds allow iOS builds from Windows |
| Build type | Expo **development builds**, not Expo Go | Sharing a file with a message and encrypted storage need native modules outside Expo Go |
| Navigation | Expo Router | Built-in route protection and deep links; file paths mirror the web URLs |
| Server data | TanStack Query | Provides infinite lists, refresh, discarding of outdated replies and offline cache, which the web app does by hand |
| Client state | Redux Toolkit | Keeps the web's auth slice. Holds only session and filters, never copies of server data |
| Forms | Local state with the web validation functions | Preserves messages and rules exactly; no form library needed |
| Styling | React Native `StyleSheet` with shared tokens | The web has its own simple black-and-white design; a UI kit would work against it |
| Secure storage | `expo-secure-store` | Token and user record |
| Cache storage | Encrypted `react-native-mmkv`, key in secure storage | Financial data should not be stored in plain text |

**Data refresh after changes**

| Change | Refreshed data |
|---|---|
| Invoice created, edited, cancelled, closed, reopened or deleted; payment recorded | Invoices, customers (outstanding balance), dashboard, settings (next number) |
| Customer or vehicle | Customers, vehicles, invoices |
| Expense | Expenses, summary, categories (usage count), dashboard |
| Category | Categories, expenses, summary, dashboard |
| Bank | Banks |
| Settings | Settings; the invoice document uses the new details |
| Staff | Staff; session, if editing own details |

**Environments:** `development`, `preview` and `production` profiles each set the API address through `EXPO_PUBLIC_API_URL`. Production refuses non-HTTPS addresses. A phone cannot reach `localhost`, so local testing uses the computer's network address; the backend already listens on all interfaces, though Windows Firewall may need to allow port 8095.

## 9. Folder structure

```
cloudhouse-transport/
├── app/                              # routes only; screens stay thin
│   ├── _layout.tsx                   # providers, session restore, route protection
│   ├── login.tsx
│   └── (app)/
│       ├── _layout.tsx               # signed-in stack; modal screens
│       ├── (tabs)/
│       │   ├── _layout.tsx           # 5 bottom tabs
│       │   ├── dashboard.tsx
│       │   ├── customers.tsx
│       │   ├── invoices.tsx
│       │   ├── expenses.tsx
│       │   └── settings.tsx
│       ├── customers/
│       │   ├── new.tsx
│       │   └── [customerId]/
│       │       ├── index.tsx
│       │       ├── edit.tsx
│       │       └── vehicles.tsx      # add or edit vehicles
│       ├── invoices/
│       │   ├── new.tsx               # start step, then form
│       │   └── [invoiceId]/
│       │       ├── index.tsx
│       │       ├── edit.tsx
│       │       ├── document.tsx      # full-page preview
│       │       ├── payment.tsx
│       │       ├── payments.tsx
│       │       └── share.tsx
│       ├── expenses/
│       │   ├── new.tsx
│       │   ├── categories.tsx
│       │   └── [expenseId]/
│       │       ├── index.tsx
│       │       └── edit.tsx
│       └── settings/
│           ├── numbering.tsx
│           ├── company.tsx
│           ├── password.tsx
│           └── staff/
│               ├── index.tsx
│               ├── new.tsx
│               └── [staffId]/{edit,reset-password}.tsx
├── src/
│   ├── core/                         # copied or adapted logic; no UI
│   │   ├── PARITY.md
│   │   ├── types/  services/  utils/
│   │   ├── http/                     # Axios client, 401 handling, error text
│   │   └── permissions.ts
│   ├── features/
│   │   ├── auth/  dashboard/  customers/  invoices/
│   │   ├── payments/  expenses/  settings/  staff/
│   │   └── invoices/document/        # HTML template, PDF, print, share
│   ├── ui/                           # buttons, inputs, sheets, date picker, toast
│   ├── theme/                        # colours, spacing, typography
│   ├── storage/                      # secure store, encrypted cache
│   └── store/                        # auth and filter slices
├── assets/
├── test/                             # fixtures, API mocks, setup
├── e2e/                              # Maestro flows
├── app.config.ts
├── eas.json
├── .env.example
└── package.json
```

## 10. Navigation and authentication flow

### 10.1 Navigation

```
Root
├── Login                        (signed out)
└── Signed in
    ├── Tabs
    │   ├── Dashboard
    │   ├── Customers  → Detail → Edit / Vehicles / Invoice
    │   ├── Invoices   → Detail → Document / Edit / Payment / Payments / Share
    │   ├── Expenses   → Detail → Edit;  Categories
    │   └── Settings   → Numbering / Company / Password / Staff → Add / Edit / Reset
    └── Modal screens: create and edit forms, payment, share
```

- Tabs without permission are hidden. The fallback home screen is Expenses, as on the web.
- Each tab keeps its filters, search text and scroll position until sign-out or app restart, matching the web's per-session memory.
- After creating an invoice, its detail screen replaces the form. Back returns to the list, not to a completed form.
- Android back closes the top sheet first. Forms with changes ask before discarding; a form that is saving cannot be closed.

### 10.2 Authentication

```
App opens
  ├─ no stored token ──────────────► Login
  └─ token found ─► show app ─► GET /session
                                  ├─ 200 → update user and permissions
                                  ├─ 401 → sign in again (see below)
                                  └─ no network → show saved data until the token expires

Login ─► POST /login ─► store token and user securely ─► Dashboard
```

- **Any 401:** handled once, even if several requests fail together. The invalid token is deleted and a full-screen sign-in covers the app, hiding all data.
  - The **same user** signs in: the app continues and an open form is intact. The failed save is not resent automatically.
  - **Another user** signs in, or sign-in is cancelled: forms, saved data and filters are erased.
- **Session expiry:** the app reads the expiry time in the token and warns before opening a long form if little time remains.
- **Change password:** other devices are signed out. This device saves the new token from the response. If none is returned, the user signs in again.
- **Deactivated account or password reset:** the next request returns 401 and sign-in is required; a deactivated user cannot pass it.
- **Sign out:** clears token, cached data, filters and downloaded files. There is no server logout route; the token stays technically valid until it expires, as on the web.
- **Forgotten password:** shows the web's existing text telling the user to ask a colleague to reset it.

## 11. Screen-by-screen plan

Unless stated otherwise, every screen has loading, empty, error-with-retry and offline states, and every list supports pull to refresh.

### 11.1 Authentication

| Web | Mobile screen | Interaction |
|---|---|---|
| `/login` | **Login** | Email keyboard, show/hide password, password manager autofill, inline errors, server error below the form, button disabled while sending |
| Sidebar email and sign out | **Settings tab**, account section | Name and email at the top; Sign out at the bottom |

### 11.2 Dashboard

| Web | Mobile screen | Interaction |
|---|---|---|
| 4 invoice KPI cards | **Dashboard**, top | 2 × 2 grid; amounts shrink to fit and are never cut off |
| Billed vs received chart | Full-width card | Tap a month to see exact values (replaces hover) |
| Payment modes donut | Full-width card | Percentage list below |
| Recent invoices | List card | Tap opens the invoice |
| Recent payments | List card | Display only, as on the web |
| Period selector in the header | Chips above **Financial overview** | Placed beside the data it affects; custom range opens a date sheet |
| Expense KPI cards, received vs expenses, category and mode donuts | Cards in the same order | Category donut keeps the "Other categories" grouping |
| Recent expenses, "View all" | List card | "View all" opens the Expenses tab |

### 11.3 Customers

| Web | Mobile screen | Interaction |
|---|---|---|
| `/customers` table and pager | **Customer list** | Cards with name, contact, phone, email, country, TRN, status and outstanding. Search, status chips, total count, more rows load on scroll |
| Row menu and status switch | **Action sheet** on each card | Edit, Mark active/inactive, Delete. Moving the switch here prevents accidental changes while scrolling |
| Add customer dialog | **Add customer** | Full-screen form, number pad for phone, UAE/Other choice, repeatable vehicle rows |
| Edit dialog | **Edit customer** | Same form without vehicles |
| `/customers/:id` | **Customer detail** | Details, vehicles and invoices as sections. Phone and email can be tapped to call or write |
| Vehicle section and dialog | **Vehicles form** | Add several or edit one; conflicts appear on the row concerned; delete asks for confirmation |
| Customer's invoices table | Invoice cards | Number, dates, total, balance, status; tap opens the invoice |

### 11.4 Invoices

| Web | Mobile screen | Interaction |
|---|---|---|
| `/invoices` table | **Invoice list** | Cards with number, issue date, customer, vehicle, due note ("3 days overdue"), total, balance and status. Search; status chips including Overdue |
| Row menu and Record payment | Button and **action sheet** | Same visibility rules as section 5.3 |
| New invoice dialog | **New invoice: start** | Searchable customer picker, then vehicle, then VAT choice. A customer with no vehicle gets a link to add one |
| `/invoices/new` form | **New invoice: form** | Sections: dates and references, items, deductions, terms and notes. Totals and Save stay visible at the bottom |
| 9-column item table | **Item cards** and **item editor sheet** | Description (multi-line), quantity, unit price, discount, VAT, with live taxable, VAT and gross amounts |
| Deduction rows | Deduction cards | Description and amount |
| Form error list | Summary at the top, errors on fields | Tapping an error scrolls to the field |
| Live document layout while editing | **Preview** button | Shows the document with number "AUTO" |
| `/invoices/:id/edit` | **Edit invoice** | Same form, plus the VAT switch. Shows the web's message if no longer unpaid |
| `/invoices/:id` | **Invoice detail** | Native summary first: status, total, paid, balance or written off, items and deductions. Main actions below, others in a menu |
| Invoice sheet | **Document** | Exact A4 layout with pinch to zoom |
| Cancel / Close dialogs | **Sheets** | Same explanation text, optional reason or note, amount to be written off |
| Reopen / Delete | **Confirmation** | Delete warns when payments will also be deleted |
| Print / Save PDF | **Print** and **Save PDF** | System print dialog; file saved or shared |
| Share dialog | **Share invoice** | Editable message, PDF status, WhatsApp, Email, Save PDF, Copy message |

A minus key must be available for unit price, because the iOS decimal keypad has none. The item editor will include a +/− button.

### 11.5 Payments and banks

| Web | Mobile screen | Interaction |
|---|---|---|
| Record payment dialog | **Record payment** | Invoice total, paid and balance at the top. Full/Partial switch, amount, result text ("Balance left after this payment…"), mode, bank, date, reference, notes, Close invoice option |
| Bank field | **Bank picker sheet** | Choose "No bank", choose, add or delete a saved bank |
| Payment details dialog | **Payment history** | Cards with date, method, bank, reference, notes, amount and balance after. Written-off amount at the end. Read-only |

### 11.6 Expenses and categories

| Web | Mobile screen | Interaction |
|---|---|---|
| `/expenses` summary bar | **Expense list**, top | Period total and count, today, this week, this month, biggest category |
| Filters | Search and **filter sheet** | Period, custom dates, category and mode. Active filters appear as removable chips |
| Expense table | Cards | Description, attachment count, category, date, mode, bank, recorded by, amount |
| Row menu | **Action sheet** | Edit, Delete |
| Expense details dialog | **Expense detail** | All fields, created and edited by, attachments |
| Add/Edit dialog | **Expense form** | Same fields and rules. Category picker includes "Add new category" |
| Attachment drop area | **Attachment buttons** | Take photo, Choose photos, Choose files. Size, remove button and upload progress |
| Open/download attachment | **Viewer** | Images open in the app; PDFs open in the phone's viewer; either can be saved or shared |
| Manage categories dialog | **Categories** | Add, rename, activate/deactivate, delete. A category in use explains why it cannot be deleted |

### 11.7 Settings and staff

| Web | Mobile screen | Interaction |
|---|---|---|
| `/settings` (one long page) | **Settings menu** | Account, Invoice numbering, Company and bank details, Change password, Staff, app version, Sign out |
| Invoice numbering card | **Invoice numbering** | Live preview of the next number, using the Dubai year |
| Company and bank card | **Company and bank details** | Two sections. States that changes affect existing invoices too |
| Change password card | **Change password** | Three password fields |
| Staff card | **Staff list** | All/Active/Inactive chips with counts, Admin label, contact, location and date added |
| Staff menu and status switch | **Action sheet** | Edit, Reset password, Activate/Deactivate, Delete, following section 4.3 |
| Staff dialog | **Add / edit staff** | Same fields |
| Generated password dialog | **Password screen** | Shown once, with Copy and Copy both. Leaving requires pressing Done. Never stored or logged |
| Reset password dialog | **Reset password** | New password and confirmation |

## 12. UI/UX adaptation

**Visual style:** keep the web's black-and-white identity: ink `#111111`, background `#f5f5f5`, cards `#ffffff`, lines `#dcdcdc`, errors `#b3001b`, Inter font. Version 1 uses a light theme only, like the web.

| Web pattern | Mobile pattern |
|---|---|
| Sidebar | Bottom tabs |
| Tables | Cards showing the same fields |
| Row menus | Action sheets with destructive actions last |
| Small dialogs | Bottom sheets |
| Large form dialogs | Full-screen forms with a fixed Save button |
| Dropdowns | Picker sheets, with search for long lists |
| Page numbers | Loading on scroll, with "Showing 20 of 134" |
| Hover details | Tap |
| Drag and drop | Camera, photo and file pickers |
| Custom calendar | The same calendar in a sheet, with minimum and maximum dates |

**Usability and accessibility**

- Touch targets of at least 44 pt (iOS) or 48 dp (Android).
- The keyboard never covers the active field or the Save button.
- Text respects the phone's font size. Amounts shrink or wrap, never cut off.
- Status is shown in words, not colour alone. Controls and charts have screen reader labels.
- Tablets get wider layouts and two columns where useful. Phones are the priority, in portrait; the invoice document can rotate.
- All text is English, as on the web, but Arabic customer data must display correctly, including in PDFs.

## 13. Device features and third-party integrations

### 13.1 Invoice PDF, print and preview

The web makes its PDF by photographing the page, which is impossible in React Native. A single function, `buildInvoiceHtml(invoice, company)`, will produce the document for all three uses:

| Use | Tool |
|---|---|
| Preview | `react-native-webview`, with JavaScript disabled |
| PDF file | `expo-print` `printToFileAsync` |
| Printing | `expo-print` `printAsync` |

The web has two different outputs today:

| | Web: Share / PDF | Web: Print | Mobile: all uses |
|---|---|---|---|
| Method | Photograph of the page | Browser printing | Phone's print engine |
| Text | Image, not selectable | Sharp | Sharp and selectable |
| Long invoices | Image is sliced, so a row can be cut in two | Column headings repeat | As web print |
| Short invoices | Fixed filler space | Stretched to fill the page | As web print |

**What stays the same:** every field, label, order, column, number format, status watermark, total, amount in words, bank details and file name. **What can differ:** spacing, line breaks and page breaks by small amounts, and occasionally 0.01 in a VAT line (D11). This needs business acceptance (D8).

- The layout is ported from the `.tpl` styles and the web's print rules: A4, repeated column headings, no row split across pages, totals once at the end, and filler so short invoices fill the page.
- Android has no Arial font, which would change line breaks. An open font with the same letter widths (Arimo or Liberation Sans) is embedded in the document on both platforms. Arabic text needs its own check.
- iOS may not repeat table headings or fill the page as a desktop browser does. If the trial confirms this, the template splits items into pages itself.
- Images and fonts are embedded in the HTML, because iOS cannot load local files there.
- Expo defaults to US Letter, so A4 (595 × 842) must be set explicitly. Margins use an option on iOS and `@page` CSS on Android.
- All customer text must be HTML-escaped.
- The file name stays `Invoice-<number>.pdf`.

This is the highest technical risk, so it is tested on both platforms in Phase 0.

### 13.2 Other integrations

| Need | Tool | Notes |
|---|---|---|
| WhatsApp | `react-native-share`, opening the phone's share menu with PDF and message | The web does the same on phones. WhatsApp may drop the message when a file is attached, especially on iOS, so "Copy message" stays visible. A `wa.me` link to the customer's number, text only, is the fallback |
| Email | `expo-mail-composer` | Fills in recipient, subject, message and PDF. If no mail account exists, use the share menu. Android always reports "sent", so the app must not claim the email was delivered |
| Save PDF or attachment | Share menu on iOS ("Save to Files"); folder picker on Android | `expo-file-system` provides the folder picker (`Directory.pickDirectoryAsync`). Test on real devices in Phase 0 |
| Camera and photos | `expo-image-picker` | Convert to JPEG and reduce large images. Recover the photo if Android closes the app while the camera is open |
| Files | `expo-document-picker` | PDF, JPG, PNG, WEBP |
| Download with sign-in token | `expo-file-system` | Downloads accept the `Authorization` header. Temporary files, removed after use and at sign-out |
| Clipboard | `expo-clipboard` | Message and generated password |
| Connection status | `expo-network` | Offline banner |

### 13.3 Permissions

| Permission | When requested | If refused |
|---|---|---|
| Camera | First "Take photo" tap | Explain, link to phone settings; files and photos still work |
| Photos | Uses the system picker, which normally needs no broad access | Choose a file instead |

No location, contacts, microphone or notification permission is requested. The microphone entry that the image picker can add will be disabled.

### 13.4 Notifications

There are no push notifications in the web app or backend, so version 1 has in-app messages only. If approved later (D4), the backend would need a device table, registration routes, a daily overdue check and a push service.

## 14. Offline and unreliable networks

### 14.1 Reading

Recently viewed lists, details and the dashboard stay readable offline while the 12-hour session is valid, marked "Offline, last updated 14:32" (D9). After that, the user must connect and sign in. Saved data is encrypted, belongs to one user and is erased at sign-out. Files are not cached.

### 14.2 Writing

**Creating and editing require a connection.** Offline writes are excluded on purpose: invoice numbers, balances, vehicle conflicts and statuses depend on the server's current data, and a delayed payment could be wrong or refused. If a save fails, the form keeps everything that was entered.

### 14.3 Lost replies

A save can succeed even though its reply is lost. For new payments, invoices and expenses the app will:

1. Never retry automatically.
2. Show "We could not confirm whether this was saved".
3. Reload the relevant invoice or list so the user can check.
4. Allow another attempt only after that reload.

This reduces the risk of duplicates but cannot remove it. A complete fix is a small backend change: a unique request key that the server refuses to process twice. It is recommended after version 1, with separate approval because it changes `billing-app`.

## 15. Security

- Tokens are kept only in the phone's secure storage, never in logs, normal storage or URLs.
- iOS may keep secure storage after an app is removed, so the first launch after installation clears it.
- Production uses HTTPS only. The unencrypted exception applies to development builds.
- No secrets in the app or repository. The API address is not secret.
- Logs exclude tokens, passwords, request bodies and customer data.
- The WebView loads only generated HTML, with JavaScript and navigation disabled.
- Permission checks in the app are for convenience; the server enforces access.
- Optional later addition: fingerprint or face unlock. It would protect the open app but not extend the 12-hour session.

## 16. Testing strategy

| Level | Tools | Scope |
|---|---|---|
| Unit | Jest | Calculations, rounding, amounts in words, periods, Dubai dates, validation, permissions, vehicle conflicts, WhatsApp numbers |
| Parity | Jest with saved cases | Mobile results must match saved web results for rules and text, and saved server results for money. Includes the known rounding cases (F13) |
| Components | React Native Testing Library | Forms, action visibility for every invoice status, error and empty states |
| API | Mock Service Worker, or an Axios mock if it proves unreliable in React Native | Response shapes, 401, 403, 409, 429, timeouts, uploads |
| Integration | Local backend and **test database** | Full create, edit and delete flows |
| End to end | Maestro | Critical flows on Android and iOS |
| Manual | Real phones | Camera, PDF, print, WhatsApp, email, poor connections |

**Test data:** use `backend/seed/test_data.sql` in a database whose name ends in `_test`. Never test against real business data.

**Critical end-to-end flows**

1. Sign in, restart the app, sign out.
2. Add a customer with two vehicles; try a vehicle number already in use.
3. Create a VAT invoice with a discount and a deduction; compare totals and PDF with the web app.
4. Record a partial payment, then a full one; check status and history.
5. Record a partial payment with "Close invoice"; reopen it.
6. Cancel, reopen and delete an invoice.
7. Add an expense with a camera photo and a PDF; edit it and remove one file.
8. Add staff, sign in with the generated password, then deactivate them and confirm sign-out.
9. Change password and confirm another device is signed out.
10. Lose the connection while saving a payment; confirm no automatic duplicate.

**Special cases:** phone set to another time zone around midnight in Dubai, very large amounts, negative lines, Arabic text, invoices longer than one page, large system font, small screens, HEIC photos, 5 MB files.

**Devices:** Android 7 or later and iOS 16.4 or later (Expo SDK 58 minimums). Test at least one low-cost Android phone, one recent Android phone, one small iPhone and one recent iPhone.

## 17. Development phases and checklist

Sizes are relative: S, M, L. Each phase ends with a working build and passing tests.

### Phase 0: Setup and technical trials (M)
- [ ] Plan approved
- [ ] Expo and Apple Developer accounts available, and test phones registered
- [ ] Create the Expo project, lint, type check, tests and GitLab CI
- [ ] Development, preview and production profiles; `.env.example`
- [ ] Trial: invoice HTML to A4 PDF on Android and iOS, one page and several pages
- [ ] Trial: share a PDF with a message to WhatsApp and email
- [ ] Trial: embedded font, Arabic text, repeated headings and page filling on both platforms; business accepts samples (D8)
- [ ] Trial: upload a camera photo and download an attachment
- [ ] Trial: save a file on Android and iOS

*Exit:* every trial works on real devices, or an alternative is agreed.

### Phase 1: Core and sign-in (M)
- [ ] Copy types, services and utilities; write `PARITY.md`, saved parity cases and exact money arithmetic
- [ ] Request and response types checked against section 6.2
- [ ] HTTP client, error messages, 401 handling
- [ ] Secure storage, session restore, permissions, sign-in over an open form
- [ ] Theme and shared components, including date, search and bank pickers
- [ ] Login, tabs, sign out

*Exit:* sign-in, restart and session expiry work on both platforms.

### Phase 2: Customers and vehicles (M)
- [ ] List, search, filter, scroll loading
- [ ] Detail, add, edit, activate/deactivate, delete
- [ ] Vehicles and conflict messages

*Exit:* flow 2 passes.

### Phase 3: Viewing invoices (M)
- [ ] List and filters
- [ ] Detail and document preview
- [ ] PDF, print, share

*Exit:* the business accepts PDFs compared with the web print output for an agreed sample set.

### Phase 4: Invoice changes and payments (L)
- [ ] Start step, form, item editor, deductions, live totals
- [ ] Edit, cancel, close, reopen, delete
- [ ] Record payment, payment history
- [ ] Lost-reply handling

*Exit:* flows 3, 4, 5, 6 and 10 pass.

### Phase 5: Expenses (L)
- [ ] List, summary, filters
- [ ] Form, detail, delete
- [ ] Attachments and viewer
- [ ] Categories

*Exit:* flow 7 passes.

### Phase 6: Dashboard (M)
- [ ] KPIs, charts, recent lists
- [ ] Financial overview and periods

*Exit:* all figures match the web dashboard on the same data.

### Phase 7: Settings and staff (M)
- [ ] Numbering, company details, change password
- [ ] Staff list, add, edit, activate/deactivate, reset, delete

*Exit:* flows 8 and 9 pass.

### Phase 8: Hardening and release preparation (M)
- [ ] Offline cache and banner
- [ ] Accessibility, tablets, performance on a low-cost phone
- [ ] Security review
- [ ] Production API address, app ID, icon and splash screen (D1, D6, D7)
- [ ] End-to-end suite and module-by-module comparison with the web app

### Phase 9: Release (S)
- [ ] User acceptance testing with admin and staff
- [ ] Privacy policy, store details, test account for reviewers
- [ ] Signed builds and internal release
- [ ] Wider release after approval
- [ ] Update and support instructions in `README.md`

Phases 2, 5, 6 and 7 can run in parallel once Phase 1 is complete, because it includes the pickers they share. Links to invoices from customers and the dashboard are connected in Phase 3. Phase 4 depends on Phases 2 and 3.

## 18. Dependencies

Install with `npx expo install` so Expo selects compatible versions; for example, SDK 58 uses React Native 0.88 although 0.89 is available. Commit the lock file.

**Package trial, 15 December 2026.** All packages below except `eas-cli` and Maestro were installed together in a temporary project outside this repository. The app packages bundled for Android and iOS, an Android native project was generated, and Expo's health check passed 20 of 20. Not tested: compiling the native apps, running on a phone, and the test tools. The trial found two problems, both solved:

| Problem | Solution |
|---|---|
| `react-dom` 19.3.1 is installed indirectly and conflicts with SDK 58's React 19.3.0, which stops installation | Pin `react-dom` to exactly 19.3.0, although the app has no web version |
| The `react-native-share` plugin crashes the build when added without options, which is what Expo does automatically | Configure it with the WhatsApp app names in `app.config.ts` |

The generated Android project also requested microphone access, so it must be switched off explicitly (section 13.3).

| Purpose | Packages |
|---|---|
| Platform | `expo` 58.1, `react-native` 0.88.2, `react` and `react-dom` 19.3.0, `expo-router` 58.1, `typescript` 6.0 |
| Build | `expo-dev-client`, `expo-build-properties` (local HTTP for development builds only), `eas-cli` |
| Data and state | `@tanstack/react-query` 5 with `@tanstack/react-query-persist-client` and `@tanstack/query-sync-storage-persister`, `@reduxjs/toolkit` 2, `react-redux`, `axios` 1 |
| Storage | `expo-secure-store`, `react-native-mmkv` 4 with `react-native-nitro-modules` |
| Interface | `react-native-svg`, `react-native-webview`, `react-native-keyboard-controller`, `expo-font`, `expo-image`, `react-native-screens`, `react-native-safe-area-context`, `react-native-gesture-handler`, `react-native-reanimated`, `react-native-worklets` |
| Files and sharing | `expo-print`, `expo-sharing`, `react-native-share` 12, `expo-mail-composer`, `expo-file-system`, `expo-image-picker`, `expo-image-manipulator`, `expo-document-picker`, `expo-clipboard`, `expo-intent-launcher` |
| Device | `expo-network`, `expo-constants`, `expo-linking`, `expo-splash-screen`, `expo-status-bar` |
| Testing | `jest`, `jest-expo`, `@testing-library/react-native`, `msw`, Maestro |

**Required outside the code**

- Node.js 22.13 or later.
- An Expo account for cloud builds. iOS builds cannot be made directly on Windows.
- An Apple Developer account and a Google Play developer account for distribution.
- A hosted HTTPS API and a separate test server.
- Physical Android and iOS devices.

SDK 59 is in pre-release. Start on SDK 58 and upgrade only between phases.

## 19. Risks

| Risk | Likelihood | Impact | Response |
|---|---|---|---|
| Mobile PDF differs from the web invoice | Medium | High | Phase 0 trial; comparison with sample invoices |
| Duplicate payment after a lost reply | Medium | High | Section 14.3; later backend request key |
| Production API not ready | Medium | High | Resolve D1 early; needed for use outside the office network |
| Web and mobile rules drift apart | Medium | High | `PARITY.md`, parity tests, server as final authority |
| An API change breaks installed apps | Medium | High | Backward-compatible API changes; release mobile first where needed |
| WhatsApp sharing differs between phones | Medium | Medium | Phase 0 trial and two fallbacks |
| Long forms lost when a session expires | Low | Medium | Expiry warning, and sign-in over the open form |
| iOS and Android lay out the PDF differently | Medium | High | Embedded font; own page splitting if needed; trial on both before other work |
| Web and mobile show a VAT line 0.01 apart | High | Low | Expected with D11; the server total is the same. A web fix needs separate approval |
| Large customer or invoice lists are slow | Low | Medium | Paging; only the pickers and customer detail load everything, as on the web |
| Store review delays | Medium | Medium | Internal channels first; reviewer account prepared early |

## 20. Assumptions and open information

**Assumptions**

- Users have a connection for most work; offline use is reading only.
- English only, AED only and light theme only, as on the web.
- Admin and staff keep identical access.
- The hosted API will run the same version as commit `e09d0cb`, and its proxy will accept uploads of at least 25 MB plus overhead (5 files of 5 MB).
- The proxy passes the real client address to the API. Otherwise all users share one login limit (F5).

**Information still needed**

| Item | Needed for |
|---|---|
| API and test server addresses (D1) | Testing outside the office network; release |
| 5 to 10 real or realistic invoices, including long, deducted, VAT-free and Arabic ones | PDF acceptance |
| Names of the people who approve PDFs and do acceptance testing | Phases 0 and 9 |
| Phones and tablets used by staff, and whether WhatsApp or WhatsApp Business is used | Device testing |
| Apple, Google and Expo accounts, and who owns them | First iPhone trial in Phase 0; release |
| Logo, icon, app ID (D6, D7) and privacy policy | Release |

**Not verified by this review:** behaviour on real phones, PDF appearance, WhatsApp behaviour, app store acceptance, and the web app and its backend tests while running.

## 21. Definition of done

Version 1 is complete when:

- [ ] Every row in section 11 works on Android and iOS.
- [ ] All 44 routes in use are covered by tests (45 if D3 is approved).
- [ ] Saved totals, statuses and dashboard figures match the web app on the same data.
- [ ] PDFs are accepted by the business as equivalent to the web invoice.
- [ ] Every rule in section 5 has an automated test or a documented manual check.
- [ ] The 10 critical flows pass on real devices.
- [ ] The existing web app and backend have not been modified.

**Next step:** approve this plan, with any changes to decisions D1 to D12. Phase 0 starts only after approval.
