# Super Admin Console: visual and functional QA report

Date: 2026-12-23 (first round and the closure round, section 12). Reference: the POS Super Admin Console (`C:\Users\Gopika krishna S\Downloads\POS`, read-only). Tested: CloudHouse Transport's console (`superadmin-web/`) against its backend (`backend/`, port 8095, database `cloudhouse_transport_test`).

**Update 2026-12-24:** Plans were removed from Transport after this report (migration `0037_remove_plans.sql`). The Plans page, the wizard's Plan field and Change plan no longer exist; a business's subscription is set up and priced in Actions › Billing. The plan rows below were updated to say so; the "QA Plan" record was removed with the plan tables.

**Status key**
- **PASS**: tested and working.
- **FAIL**: tested and not working.
- **FIXED**: corrected and retested.
- **BLOCKED**: could not be tested.
- **NOT TESTED**: not actually verified.

Every PASS, FAIL and FIXED below comes from actions performed in a real browser. Nothing here is from reading code alone.

---

## 1. How the two consoles were run

### CloudHouse Transport
- **Console:** the existing Vite dev server on `http://localhost:5173`. It was already running and was left as it was.
- **Backend:** `go run .` on port 8095, against `cloudhouse_transport_test`.
- **Startup checks:** both started, sign-in works, and the database answers. Every list, detail and settings endpoint returned 200 in under 5ms.

### POS (reference)
POS's backend was **not** started. On startup it runs `migrate.Exec` against the POS database and starts cron jobs that write to it (expiry, plan sync, refunds, web orders), and signing in writes audit rows. That would break the rule "no migrations or write operations against the POS database".

Instead, POS's **own frontend code** was run in **POS's built-in super admin demo mode** (`demoBackend.ts`). That mode answers every console request inside the browser, with POS's own sample data and the same rules as the real module. Nothing reaches a database. How it was run without touching POS:

- POS's `.env` sets `VITE_SUPERADMIN_DEMO=false`. For this run only, it was overridden with process environment variables (`VITE_ENABLE_SUPERADMIN=true`, `VITE_SUPERADMIN_DEMO=true`). No POS file was edited.
- POS's Vite was started with a config kept in the scratchpad: its cache was in the scratchpad, and POS's print-agent plugin (which builds a Go binary) was left out. It ran on port 5199.
- **POS's `node_modules` is incomplete.** `i18next`, `react-i18next`, `@zxing/browser` and `@zxing/library` are listed in its `package.json` but not installed, so POS cannot render as it stands. Those four packages, at POS's declared versions, were installed into a **scratchpad folder** and aliased in. React stayed POS's own copy. Neither POS nor Transport got any new dependency.
- **Proof POS is untouched:**
  - The MD5 manifest of all 3,573 POS files (excluding `node_modules` and `.git`) is identical before and after.
  - `find -newer <launch marker>` over POS's top four folder levels, including `node_modules`, lists nothing.
  - `git status` in `pos-application` is clean, and HEAD is unchanged (`2fc6fed`).
  - The POS dev server was stopped when the run finished.

### Browser automation
- **Tool:** headless Chrome driven through the Chrome DevTools Protocol by a small script in the scratchpad. No Playwright or other package was installed; neither project has one.
- **How it acts:** clicks are real mouse presses at each element's centre; fields are filled as a user would.
- **What it records:** every console error and warning, uncaught exception, failed request and 4xx/5xx response, per step.
- **Screen sizes:** 1440×900 (desktop) and 390px (phone).

**Limits:**
- This is not a person watching a visible browser.
- Hover states were not captured.
- Native browser pop-ups (the "Please fill out this field" bubble) appear in screenshots but were not clicked.

---

## 2. Pages opened and inspected

| Page | POS | Transport | Result |
|---|---|---|---|
| Sign in | Opened, captured | Opened, captured | **FIXED**: Transport's footer had extra text (#65). The logo is Transport's own. The subtitle wraps onto two lines because of the longer product name, which is acceptable. POS's Cloudflare Turnstile box is POS-only. |
| Businesses (list, tabs, toolbar) | Opened, scrolled (full page) | Opened, scrolled (full page) | **PASS**: identical measurements (table below). Toolbar differences are decided items: App sign-up is N/A (#14); the status filter is a Transport need (#15). |
| New business wizard | Opened | Opened, all 5 steps | **PASS**. The step labels show in full in Transport (#56). POS clips them ("Brandi…", measured: 97px buttons, labels 2px too narrow). That is a POS-side kit defect. |
| Business page: Overview | Opened, scrolled | Opened, scrolled | **PASS**: the toolbar, tabs, stat cards, panels and label/value columns line up to the pixel. |
| Business page: Activity log | Opened | Opened | **PASS**: same kit table. |
| Business page: WhatsApp / SMS & email tabs | Opened | none | N/A: messaging is a POS feature, decided in the audit. |
| Business page: Users / Support access tabs | none | Opened | N/A: Transport needs, decided in the audit. |
| Actions menu | Opened | Opened | **FIXED**: the grouping and colours now follow POS (#64). |
| Plans (POS only) | Opened | Not applicable: removed from Transport | Transport has no plans. |
| Packages | Opened | none | N/A: Transport has no packages (audit #14 group). |
| Messaging | Opened | none | N/A. |
| Audit Log | Opened, scrolled | Opened, scrolled | **PASS**. The toolbar sits flush in the frame exactly as in POS; last round's inset (#57) was reverted. |
| My account | none | Opened | N/A for POS. Transport: **PASS** (section 4). |
| Phone (390px): businesses | Captured | Captured | **PASS**: the same card layout (name and toggle, then subscription · status · renewal). |
| Phone (390px): business page | Opened in the closure round (section 12.2) | Captured, measured | **FIXED** in the closure round: the top bar overflowed by 3px (#69). Tabs wrap onto two lines in **both** consoles (POS tabs are 78px tall, Transport's 58px). |
| Phone (390px): Audit Log | none | Captured | **PASS**. |

### Measured layout (1440×900, same page, same element)

| Element | POS | Transport |
|---|---|---|
| Sidebar | x 0, w 248 | x 0, w 248 |
| Top bar | h 69, title 19px | h 69, title 19px |
| Summary card | 280 × 72 at y 85 | 280 × 72 at y 85 |
| Toolbar / search / buttons | y 173, h 36 / w 220 / 12px | y 173, h 36 / w 220 / 12px |
| Table header row | h 38, 12px | h 38, 12px |
| Nav item | 223 × 38, 16px | 223 × 38, 16px |
| Detail: Login as button | x 1087, 80 × 27 | x 1087, 80 × 27 |
| Detail: tab / stat / panel | 96 × 38 / 380 × 74 / w 572 | 96 × 38 / 380 × 74 / w 572 |
| Panel label / value columns | x 283 (w 203) / x 500 | x 283 (w 203) / x 500 |

Font (SaInter), sizes, colours, borders and radii come from the shared kit, which is byte-identical to POS's (`diff -rq`). The only colour difference is the accent: POS's pink against the kit's violet. That is still waiting on your decision (#53).

---

## 3. Dialogs opened (POS and Transport)

| Dialog | Result |
|---|---|
| DevTools PIN | **PASS**: same kit dialog. |
| Demo period | **PASS**. |
| Rebuild — all businesses | **PASS** layout; the run itself had a bug, now **FIXED** (#66). POS's version picks Windows/macOS builds (desktop app); Transport's re-derives invoice figures. |
| App sign-up | Opened in POS. N/A in Transport (#14). |
| New business / Edit details wizard | **PASS**. |
| Login as | **PASS**: the same list layout. Transport gives a one-time code where POS opens a new tab (decided earlier). |
| Features | **PASS**: same kit toggles. |
| Escape key | Doesn't close dialogs in **either** console: the kit dialog has no Escape handler. Parity, recorded here for information. |

---

## 4. Workflows tested in Transport

All of these used safe test records created during the test. The existing CLOUDHOUSE TRANSPORT business was only read, rebuilt (that changes nothing when the figures are right) and opened in Login as.

| # | Workflow | Steps actually performed | Result |
|---|---|---|---|
| W1 | Search, filter, tabs | Searched "cloud" (1 match); searched "zzzz" ("No business matches"); opened the status filter (6 options) and picked "All statuses" (the menu closes); clicked the Demo and Production tabs; clicked a row (opened `/businesses/2`) | **PASS** |
| W2 | Create a business | + New business; Next with an empty name ("Business name is mandatory"); country "A1" ("Two-letter country code"); walked Branding, Sections and Administrator; empty admin ("Name is mandatory", "Enter a valid email"); filled it in; Review; Create | **PASS**: "QA Test Haulage is ready", the one-time password shown once, the business in the list |
| W3 | Edit, then reload | Edit details; opened "Owner contact and address"; set contact person and phone; Save changes; reloaded | **PASS**: "Business details saved", the values still there after reload |
| W4 | Features | Switched Expenses off, reloaded, then switched it back on | **PASS**: "Expenses off: saved", the module list updated after reload |
| W5 | Users | Add user with empty fields (validation shown), then filled; Deactivate (reason required, "was deactivated", Inactive); Activate ("can sign in again"); Reset password (reason, then the new password shown once inline with Copy) | **PASS** |
| W6 | Login as | Picked a staff user: the code appeared within 0.5s with its 2:00 countdown and "not shown again". Support access tab: session listed. Picking an account that is also a platform admin: refused with a clear message (a 409, by design) | **PASS** |
| W7 | Suspend / Reactivate | Actions › Suspend; confirmed without a reason ("Please give a reason"); with a reason → Suspended, toast; Reactivate → Active, toast | **PASS** |
| W8 | Rebuild (one business and all) | Start rebuild | **FAIL → FIXED**: stuck on "Queued 0%" for 10s+ (#66). After the fix: "All 1 business rebuilt" and "All 2 businesses rebuilt", with 25 invoices and 29 payments checked |
| P1–P7 | Plans | Removed from Transport on 2026-12-24 | n/a |
| S1 | Demo period | 7 → 8 saved (reopening shows 8; audit entry with reason) then back to 7; without a reason the browser's "Please fill out this field" (same as POS); 0 days ("Days must be between 1 and 365"); Cancel keeps the value | **PASS** |
| S2 | DevTools PIN | Set PIN with "12" ("PIN must be 6 digits"); 246810 saved (masked, Show/Copy, "Updated …") | **PASS**. **Note:** the dev database now has a DevTools PIN (246810) |
| D1–D6 | Demo businesses | Empty Demo tab ("No demo businesses here"); + New demo (5 steps, "QA Demo Movers is ready"); Extend by 3 days with a reason (the audit shows the new end date); Convert to production (moved to Production) | **PASS**. As in POS, these kit dialogs close without a toast |
| A1–A2 | Audit Log | Search "QA Test" (matching entries); the action filter lists every logged action; picking "Suspended business" filters to that entry | **PASS** |
| C1–C2 | My account | Empty ("Enter your current password", "at least 12 characters"); short password; mismatch ("do not match"); wrong current password ("Current password is incorrect", an expected 400). The real password was **not** changed | **PASS** |
| B1 | Billing | Actions › Billing opens the Billing window (subscription, charges, history); closed | **PASS** (opened only; no subscription set up) |
| X1–X4 | Export and deletion | Export all data with a reason (Ready, 12.7 KB, Download); Archive (reason, Archived, toast; menu now shows Restore); Schedule permanent deletion with empty fields (three messages), then with the code, password and reason ("Deletion scheduled", confirmable from Jan 22, 2027); Cancel deletion ("Nothing was deleted", history updated) | **PASS** (layout **FIXED**, #67) |
| L1–L3 | Sign out / sign in | Sign out → `/login`; a console page while signed out → `/login`; empty form (two messages); wrong password ("Wrong email or password", an expected 401); real password → Businesses | **PASS** |
| N1 | Unknown address | `/audit` → "Page not found · Use the menu to continue" | **PASS** |

---

## 5. Console and network errors

| Console | Findings |
|---|---|
| Transport | **None unexpected** across every run. The only error responses were the deliberate ones: 400 for a wrong current password, 401 for a wrong sign-in, and 409 for logging in as an account that's also the platform admin. No React errors, missing assets or broken routes. |
| POS (reference, not fixed) | A failed request to `127.0.0.1:9124/agent/events` (the print agent, left out of this run); a Cloudflare Turnstile warning (110200, no site key on 127.0.0.1); and a React Router warning ("No `HydrateFallback` element"). All are POS-side, caused by running it locally in demo mode. |

---

## 6. Corrections made in this round (Transport only)

| # | Problem | Fix | File |
|---|---|---|---|
| 66 | Rebuild never ran (stuck on "Queued"): a mount flag broken by React StrictMode | The flag is reset on every mount, plus a StrictMode regression test (fails without the fix, passes with it) | `superadmin-web/src/pages/business/ToolbarDialogs.tsx`, `superadmin-web/src/test/screens.test.tsx` |
| 64 | Actions menu grouping and colours differed from POS | Plain group (billing, demo steps, Suspend/Reactivate/Restore, Rebuild, Export data), one divider, then a red group (Archive, Delete permanently) | `superadmin-web/src/pages/BusinessDetailPage.tsx` |
| 67 | Exports table overflowed its dialog (Download cut off) | "By" moved under the date | `superadmin-web/src/pages/business/DangerTab.tsx` |
| 65 | Login footer had extra text | Same text as POS | `superadmin-web/src/pages/LoginPage.tsx` |
| 57 | Last round's Audit Log toolbar inset moved away from POS | Reverted: POS's own layout | `superadmin-web/src/styles.css` |

The kit (`superadmin-web/src/kit/`) was not touched; it is still byte-identical to POS's.

---

## 7. Retests after the fixes

| Retest | Result |
|---|---|
| Console `npm run check`: type check, Vitest, build | **PASS**: 68/68 tests (one new), build OK |
| Rebuild one / Rebuild all in the browser | **PASS** |
| Actions menu (screenshot and colour check) | **PASS**: Suspend plain; Archive and Delete permanently red after one divider |
| Export & deletion table | **PASS**: table 660px in a 660px box; Download fully inside the dialog |
| Audit Log layout | **PASS**: matches POS |
| Login page | **PASS** |
| Full Transport visual pass again (all pages, dialogs, phone) | **PASS**: measurements unchanged, 0 console or network errors |

---

## 8. Remaining issues and open decisions

See section 12.9 for the full list after the closure round. The five open decisions (#40, #53, #41, #24 and #23) are explained, with impact and a recommendation, in `SUPERADMIN_PARITY_AUDIT.md` under "Pending items".

---

## 9. Not tested, and why (updated after the closure round)

| Item | Status | Why / where |
|---|---|---|
| POS with its real backend and database | **BLOCKED** | Starting it migrates and writes to the POS database, which is forbidden. Its demo mode was used instead. |
| POS phone business page | **PASS** (closure round) | Section 12.2. |
| Hover, pressed and focus styles | **PASS** (closure round) | Section 12.3. |
| Confirm permanent deletion | **PASS** (closure round, throwaway records) | Section 12.6. |
| Downloading an export file | **PASS** (closure round) | Section 12.4. |
| Make admin / Make staff | **PASS** (closure round) | Section 12.5. |
| Logo upload | **PASS** (closure round) | Section 12.7. |
| Setting up a subscription, recording payments and charges | **NOT TESTED** in the browser | The window was opened only. These are covered by integration tests from earlier rounds. |
| The CloudHouse Transport mobile app (Support sign-in with the code, Developer tools with the PIN) | **NOT TESTED** | Needs a phone or emulator. Only the server side of the PIN check was called (section 12.8). |
| Real phones and other browsers (Safari, Firefox) | **NOT TESTED** | Only headless Chrome with phone emulation was available. |

---

## 10. Test data left in the dev database

See section 12.8. That section has the state checked in the closure round and what each record affects.

---

## 11. Screenshots

These are in the session scratchpad, which is temporary, so copy any you want to keep: `C:\Users\Gopika krishna S\AppData\Local\Temp\claude\s\602670254163\scratchpad\qa\`

- POS: `pos1\` (pages), `pos2\` (dialogs, detail, phone), `pos4\` (phone detail).
- Transport: `tr1\` (first pass), `tr2\`–`tr8\` (workflows), `tr9\` (retest after the fixes), `tr10\`–`tr25\` (closure round).
- POS closure round: `pos5\`–`pos12\`.
- Downloaded export ZIPs: `dl\`.
- Each folder has a `log.json` with every step's result and every console or network error.

---

## 12. QA closure round

Scope: only the items left untested, blocked or unresolved after the first round. Every PASS below was performed in headless Chrome (real mouse moves, presses and keys; real file selection; real downloads) or, where stated, through the API or the Go integration tests. POS was again run only in its demo mode (see section 1).

### 12.1 The five pending decisions

All five are explained in `SUPERADMIN_PARITY_AUDIT.md` under "Pending items": what each means, its impact and a recommended resolution. **None was closed: each still needs your decision.**

| # | In short | Recommendation |
|---|---|---|
| 40 | One-step delete (POS) against archive, export, a 30-day wait, then confirm (Transport) | Keep Transport's flow: it protects financial data, and it now works end to end (12.6) |
| 53 | Accent colour: violet (kit), pink (POS) or `#2A4FE0` (Transport design spec) | `#2A4FE0`. The only difference found in the interaction states was this hue (12.3) |
| 41 | One Billing window against POS's separate windows | Closed 2026-12-24: plans were removed, so the Billing window is Transport's own |
| 24 | Owner-email step in the edit wizard | Needs a new server endpoint: no endpoint can change a user's email today |
| 23 | Edit wizard field for billing terms | Closed 2026-12-24: removed with plans; prices change in Actions › Billing |

### 12.2 Phone-width business page, and why POS stayed on "Loading…"

| Check | Result |
|---|---|
| POS phone business page, by tapping the business name at 390px | **PASS**: it opens and shows the four tabs |
| POS phone business page, by opening the address directly (IDs 1–5) | **PASS**: all load. ID 6 (doesn't exist) shows "Business not found" |
| POS: desktop page, then resized to phone | **PASS** |
| **Cause of the first round's "Loading…"** | **My test method.** The first round opened the row with a scripted `tr.click()` (no real mouse input). Replaying exactly that, POS's address didn't change for 8 seconds; after the resize the address showed `/businesses/1` while the list stayed on screen. With real taps or a direct address it never happens. It isn't a defect a person can reach, so nothing to fix |
| Transport against POS at 390px | **FIXED**: Transport's page was 393px wide (3px sideways scroll). The top bar's right side couldn't shrink, and Transport's admin email is longer than POS's demo email. Below 720px the email now shortens with an ellipsis (#69). Retest: page 390px, Sign out ends at 374px, 0 errors. At 600px and 1440px the full email still shows |
| 360px and 320px | Both consoles overflow because of the kit's tab row and the panels' 320px minimum (POS 376px wide at 360, Transport 363px). Recorded as shared kit behaviour (#70) |
| Tabs on phones | Wrap onto two lines in **both** consoles: POS's tabs are 78px tall, Transport's 58px. Parity |

### 12.3 Hover, pressed and keyboard-focus states against POS

Computed background, text, border, outline, shadow, transform, cursor and opacity were measured in both consoles. Each control was checked at rest, with the mouse over it, with the button held down, and with keyboard focus (`:focus-visible` confirmed true).

| Control | Result |
|---|---|
| Primary button (+ New business) | **PASS**: the same darkening on hover and press, and the same 3px focus ring at 18% opacity. Only the hue differs (#53) |
| Secondary button (Rebuild all) | **PASS**: identical, apart from the focus ring's hue |
| Sidebar nav item | **PASS**: identical, apart from the hue |
| Detail tab | **PASS**: identical, apart from the focus ring's hue |
| Actions menu item, and the red menu item | **PASS**: identical |
| Search field focus | **PASS**: identical |
| Business table row hover | **PASS**: identical (`oklch(0.965 0.004 290)`), pointer cursor in both |

No interaction-state defect was found. The kit is byte-identical to POS's, so this is what was expected.

### 12.4 Export download, with the file checked

| Check | Result |
|---|---|
| Download from Export & deletion (QA Test Haulage) | **PASS**: `cloudhouse-qa-test-haulage-export-1.zip`, 13,033 bytes, the same size the server reports. The server recorded the download time |
| ZIP integrity | **PASS**: every CRC is OK; 40 entries (JSON and CSV for each table, plus `manifest.json`) |
| Manifest checksums | **PASS**: all 40 SHA-256 values match the files |
| Only this business's data | **PASS**: every row with a `business_id` has 2; CLOUDHOUSE TRANSPORT's name appears nowhere |
| No secrets | **PASS**: no password hashes (`$2a$`/`$2b$`) and no support codes |
| Contents | Business, settings, modules, staff (QA Admin, QA Staff One), expense categories, audit log. `support_sessions.json` is empty by design: it holds only sessions whose code was actually used, and the test codes never were |
| Server tests `TestBusinessExport` and `TestExportFailureIsRetriedThenRecorded` (disposable test database) | **PASS** |

### 12.5 Role changes (QA Test Haulage; safe test accounts)

| Step | Result |
|---|---|
| QA Staff One: Make admin | **PASS**: the confirm dialog says they will be signed out; toast "QA Staff One is now Business Admin"; still true after reload |
| QA Staff One: Make staff | **PASS**: toast "is now Staff" |
| QA Admin (the last active admin): Make staff | **PASS**: refused with "This is the business's last active admin. Make another user admin first" (409, by design). The role is unchanged |
| End state | QA Admin is Business Admin and QA Staff One is Staff, as before the test |

### 12.6 Permanent deletion, on isolated throwaway records

**Safety first.** Every step of the purge deletes rows `WHERE business_id = ?` for one business, inside one transaction. I read this in the code before running anything. Three throwaway businesses named "QA Delete Target" were created for the test, and each was deleted. No genuine or earlier QA record was touched. Row counts per business in every table were compared before and after each deletion.

**The one deviation from normal use.** The 30-day wait was simulated by moving that one deletion's request and end dates back 31 days together. This was done with a guarded helper in the scratchpad: it works only on `cloudhouse_transport_test`, only on a scheduled deletion of an archived business named "QA Delete Target", and only for the given ID. The database's 30-day check constraint was kept satisfied, not bypassed.

My first attempt moved only the end date. The constraint refused the deletion row, but the business row's end date had already changed. The next step set both rows to the same consistent dates, so nothing was left out of step.

| Step | Result |
|---|---|
| Schedule while there is no export | **PASS**: "Schedule permanent deletion" disabled |
| Archive, export and download | **PASS** (ZIP 11,680 bytes) |
| Schedule with the wrong code | **PASS**: "Type qa-delete-target to confirm" |
| Schedule with code, password and reason | **PASS**: "Deletion scheduled. It can be cancelled until it runs." |
| Confirm before 30 days | **PASS**: the button is disabled; the server also refuses (409, "can be confirmed from 22 Jan 2027"), even with the correct password |
| After the simulated wait: Confirm button | **PASS**: enabled |
| Confirm with empty fields; with the wrong password | **PASS**: "Type qa-delete-target to confirm", "Enter your password"; "Your password is not correct" (403) |
| Confirm with code and password | **PASS**: "Deletion confirmed…". The worker deleted the business within about 1 second |
| Audit log | **PASS**: "Deletion scheduled", "Deletion confirmed" and "Business permanently deleted", with the reason |
| Isolation (row counts before and after) | **PASS**: only the throwaway business's rows were removed (business, membership, 5 modules, settings, 8 categories, its admin login). Its export and audit rows are kept as history, detached from the business. CLOUDHOUSE TRANSPORT, QA Test Haulage and QA Demo Movers are unchanged in every table |
| What happens after confirming | **FIXED** (#68): Transport stayed on the deleted business's page ("Business not found · Try again", plus a 404). POS returns to the list. Now Transport goes back to the list and refreshes only the list and audit queries. Retest with a third throwaway business: lands on the list with the toast, **0 console or network errors** |
| Server tests `TestBusinessDeletion` and `TestDeletionRefusedWhenTheBusinessChanged` | **PASS** |

### 12.7 Logo upload (QA Demo Movers, with safe generated images)

| Step | Result |
|---|---|
| Overview › Logo › Change opens the Logo window | **PASS** |
| A text file | **PASS**: "Use a PNG, JPEG or WEBP image"; Save logo disabled |
| A 1.4 MB PNG | **PASS**: "The logo can be up to 1 MB"; Save logo disabled |
| A 240×80 PNG (300 bytes) | **PASS**: preview shown, Save enabled. "Logo saved", and Remove logo appears |
| After reload | **PASS**: Logo "Set Dec 23, 2026"; the image shows in the page header and in the businesses list |
| Archived business (QA Test Haulage) | Its "Change" links are hidden, so an archived business is read-only. That is the intended behaviour |
| Server test `TestPlatformSettingsLocaleAndLogo` | **PASS** |

The test logo is still set on QA Demo Movers. **Remove logo** was not clicked; the button was only seen.

### 12.8 DevTools PIN and QA records: checked, not changed

| Record | State (read through the API) | What it affects | Action |
|---|---|---|---|
| DevTools PIN | Set to **246810** (updated 2026-12-23 10:13 UTC). The mobile check `POST /api/v1/devtools/verify-pin` accepts it (200); the check writes nothing | Before the test no PIN existed, so the mobile Developer tools screen was locked for everyone ("not set"). It now unlocks with 246810 against this dev server. The server has no "clear PIN" action, only replace | Left as is. Set your own PIN from the console (DevTools PIN) when you want |
| QA Test Haulage (ID 2) | Archived; QA Admin (admin), QA Staff One (staff); 1 export (downloaded); 1 cancelled deletion; 3 support sessions (codes never used) | Hidden from the default list. Archived, so it is read-only | Left. Safe to delete through the normal deletion flow |
| QA Demo Movers (ID 3) | Active, production; 1 admin (qa.demo@qa-demo.test); test logo set | Shows in the list as a real active business. Its admin can sign in to the mobile app with the one-time password shown at creation | Left. Archive or delete it when no longer needed |
| QA Plan (ID 1) | Removed on 2026-12-24 with the plan tables (migration 0037) | None | n/a |
| QA Delete Target (IDs 4, 5, 6) | **Deleted** by the test; only their deletion records, export history and audit entries remain, as designed | None | n/a |

Nothing in this table was changed or deleted in the closure round.

### 12.9 Remaining limitations after the closure round

1. **POS's real backend: BLOCKED.** It runs migrations and writes on startup, so POS was compared only through its built-in demo mode. Anything that depends on POS's server (real data, server-side errors) was not compared.
2. **Five open decisions** (#40, #53, #41, #24 and #23) are waiting on you; see 12.1.
3. **Accent hue.** Transport's violet against POS's pink is the only visual difference in interaction states (#53).
4. **At 360px and narrower, both consoles scroll sideways** because of the kit's tab row and 320px panels (#70). This is shared kit behaviour, left as in POS.
5. **The mobile app wasn't tested** (support sign-in with a code, Developer tools with the PIN), because no phone or emulator was available.
6. **Only headless Chrome** (with phone emulation) was used; no real phones, Safari or Firefox.
7. **Billing (subscription set-up, payments and charges)** was not driven in the browser; integration tests cover them.
8. **The 30-day wait was simulated** on throwaway records by moving the dates back. Real elapsed time wasn't tested, but the date comparison and the constraint were exercised both before and after.
9. **The first round's "Loading…" on POS** was traced to my scripted click (12.2). POS's internal reason for deferring that navigation wasn't investigated further, because a person can't trigger it.

### 12.10 Corrections in the closure round (Transport only)

| # | File | Change |
|---|---|---|
| 68 | `superadmin-web/src/pages/business/DangerTab.tsx`, `superadmin-web/src/pages/BusinessDetailPage.tsx`, `superadmin-web/src/test/screens.test.tsx` | Back to the list after a confirmed deletion, without reloading the deleted business; new test |
| 69 | `superadmin-web/src/styles.css` | The phone top bar's email shortens instead of overflowing |

Checks after the changes:
- `npm run check`: type check clean, **69/69 tests**, build OK.
- The kit is byte-identical to POS's (`diff -rq`).
- Your staged changes are preserved; my edits are unstaged only.

### 12.11 POS untouched

- The MD5 manifest of all 3,573 POS files (excluding `node_modules` and `.git`) is **identical to the original baseline**, both before and after this round's POS run.
- No file anywhere in POS (top four levels, including `node_modules`) is newer than this round's launch marker.
- `git status` in `pos-application` is clean; branch `feature_superadmin`, HEAD `2fc6fed`, both unchanged.
- One exception to report: the `.git` folder's own timestamp moved, though no file inside it changed. That is consistent with git briefly creating and removing its lock file during the read-only `git status` I ran to check.
- POS's `.env` was not edited; demo mode was set through process variables only. Nothing ran against the POS database. The POS dev server was stopped.

---

## 13. New Business modal: detailed cross-check (2026-12-24)

Both consoles ran in headless Chrome at 1440×900. POS ran in its demo mode on port 5199 (read-only, as before). Transport's console ran on 5173, against its backend on 8095 and `cloudhouse_transport_test`. Every step of the modal was captured in both consoles, before and after the changes. Each step's layout was also measured with a script.

### 13.1 What was compared

| Part | POS | Transport before | Status |
|---|---|---|---|
| Modal frame | 720×720 at (360,90), `sa-modal wide`, body 718×571, footer "Step N of 5", Cancel · Back · Next | The same | PASS |
| Step bar | Compact steps (82/97/95/122/87 px), labels shortened ("Brandi…") | Stretched steps (82/149/148/152/139) because of my own `styles.css` override | **FIXED**: override removed. Now 82/97/95/100/87; the only difference is POS's longer "Administrator" label. |
| Step 1: Short name / subtitle | "Short name (optional)" and "Sidebar subtitle (optional)" under name and code | Missing | **FIXED**: "Short name (optional)" and "Subtitle (optional)" in the same place, feeding the Branding preview, the app's top bar and the invoice letterhead |
| Step 1: other fields | Country, Business type, Package, Plan, Staff seats, owner contact | Country, Currency, Time zone, owner contact, tax and invoice fields | Kept: Transport's own fields (audit #13; the Plan field was removed with plans, audit #22) |
| **Step 2: Branding** | Full brand editor (kit `BrandingStep`), edge to edge. Left pane: **Logo** (thumbnail, Upload/Replace, ×, Shape, Backing, Letters avatar), **Colours** (Primary and Secondary, text colours, contrast warning), **Header** (Beside / Stacked / Split / In a row, Align, Spacing), **Typography** (Font, Text size). Right pane: live preview with undo/redo. | A note, a 160×90 "No logo" box and a plain file input | **FIXED**: the same kit `BrandingStep`, unchanged, edge to edge, with all four sections. The preview shows Transport's app (Home, Customers, Invoices, Expenses, "+ New invoice", an invoice). |
| Branding pane scrollbar | Hidden (POS `styles.css` hides every scrollbar) | A thin scrollbar made the controls 10px narrower (inner width 387 against 397) | **FIXED** inside console dialogs: inner width now 397, the same as POS |
| Step 3: Sections | Same layout | "Staff accounts: Lets the Business Admin add…" (wording missed in the role round) | **FIXED**: "Lets staff add and manage other staff in the app." (checked through the API) |
| Step 4 | "Administrator" | "First staff" | Kept: Transport has no business admin (audit #71–72) |
| Step 5: Review | Short name, four colour rows with swatches, Letters avatar, header, Font, Logo | One "Logo" row | **FIXED**: the same rows. Primary shows "app default" when unchanged. POS's "Sidebar header" row is called "Letterhead" here. |
| Overview "Brand colours" | Colour chips | A "Logo" row that opened a separate Logo dialog | **FIXED**: "Brand colours" row with the kit's chips, the logo date and Change, which opens the wizard at Branding. "Short name" row added under Legal name, as in POS. |

### 13.2 What the branding does in Transport (decided with you)

The editor isn't decorative: everything chosen is saved on the business and used.

- **Server.** New `brand` value on each business (migration `0036_business_brand.sql`, additive: one JSON column with an empty default, nothing changed or removed).
  - It is checked against the editor's own lists: colours, backing, the three fonts, text size, a 30-character short name, a subtitle of up to 80 characters on two lines, and the header arrangement's structure.
  - Saved when the business is created, and from the new `PUT /platform/businesses/:id/brand`, which is audited as "Changed branding".
  - Sent to the app with the session.
- **Mobile app.**
  - The business's logo replaces the CloudHouse Transport logo in the top bar, with the chosen backing and shape. With Letters avatar on and no logo, an initials badge in its colours shows instead.
  - The primary colour replaces the app's accent: primary, soft and plain buttons, the active tab pill and its label, the + button, filter dots, chips, choices, segmented controls, switches, field focus rings and the hero card glow. Text on it uses the editor's "text on primary" colour.
  - A business with no colour keeps the app's own look.
- **Invoices** (the on-screen document, the PDF and the shared PDF).
  - A letterhead arranged as in the Header section: logo, short name (or company name) and subtitle, with alignment, spacing, logo size and backing.
  - The title, the column headings and the grand-total band are in the brand's colours.
  - The chosen font (Arimo, which is embedded, or System or Serif) and text size are used.
  - Without a brand, the invoice is byte-for-byte the same black-on-white page as before (tested).
- **Fonts.** The font choices are Transport's printable ones (Arimo / System / Serif), not POS's Jakarta / Inter / System. The invoice must print the same on every phone.

### 13.3 Workflows tested in the browser (Transport)

| Test | Result | Status |
|---|---|---|
| Open "+ New business"; step bar widths | Opens at Business; 82/97/95/100/87 | PASS |
| Name, short name and two-line subtitle typed; preview shows "QA BRAND / HEAVY TRANSPORT / DUBAI" | As expected | PASS |
| Upload a text file named `.png` | Ignored: "No logo" stays. This is the kit's own behaviour (same as POS); no message is shown. | PASS (no bad file accepted); see 13.6 |
| Upload a real PNG over 1 MB (1.47 MB), then Next | Shown in the editor; Next is refused: "The logo can be up to 1 MB: choose another file or remove it." | PASS |
| That message after removing the file | It stayed on screen after the file was removed and a valid logo was chosen | **FAIL → FIXED**: cleared when the logo changes; retested by an automated test |
| Remove logo (×) | Back to "No logo" | PASS |
| Upload a wide PNG (320×100) | Thumbnail and preview show it. Shape becomes Wide, header becomes Stacked (the kit's own logic). Secondary filled from the logo's colours. | PASS |
| Primary colour picker: pick the swatch #0F766E, close | Primary #0F766E; the preview recolours | PASS |
| Font Serif, Text size Comfortable, Align Center | Preview updates | PASS |
| Review rows | Short name QA BRAND · Primary #0f766e · Secondary #7f7f76 · Letterhead Stacked · wide logo · Font serif · comfortable · Logo wide-logo.png | PASS |
| Create business | "QA Brand Test is ready" with the one-time password; no logo error | PASS |
| Business appears in the list | "QA Brand Test qa-brand-test … Active 1 staff" | PASS |
| Fresh page load of the business | Overview: Short name QA BRAND; Brand colours #0f766e #7f7f76 · logo set; the logo shows as the business mark | PASS |
| Change → wizard opens at Branding, everything as saved | "Edit — QA Brand Test", Step 2 of 4. Current logo shown; Wide, None, Stacked, Center, M, Serif, Comfortable selected; Primary #0F766E | PASS |
| Edit: remove the logo, Review, Save | Review "Logo removed [changed]"; toast "Business details saved"; Overview "no logo" | PASS |
| Edit: upload a new logo, Review, Save | Review "Logo qa-logo.png [changed]"; Overview "logo set" | PASS |
| Edit with nothing changed | "Save changes" disabled | PASS (automated test) |
| App session carries the brand | Brand set briefly on QA test business 3 through the API. The app sign-in of "QA Role Test" received it in full. Put back to the default afterwards. | PASS (API) |
| The app screens and an invoice PDF on a phone | No phone or emulator available | **NOT TESTED** (the colour, logo and letterhead logic is covered by unit tests: 10 new) |

Console errors: none, except one expected 404 when the console asked for the logo just after it was removed (the "no logo" answer).

### 13.4 Automated checks

- Console `npm run check`: type check clean, **72/72 tests** (new: logo picked in the kit editor and uploaded on create, with the brand payload; over-1 MB logo refused and cleared on removal; brand change saved with resolved colours and the classic header kept), build OK.
- App `npm run check`: type check clean, lint 0 errors (the 2 warnings are in `test/setup.ts`, not changed), **126/126 tests** (new `test/brand.test.ts`: accent, logo shape and backing, letterhead arrangement, colours, font and size, escaping, no change without a brand).
- Backend: `go vet` clean; **every package passes** against the disposable `cloudhouse_test` database. New `TestBusinessBrand` covers: create with a brand; the session carries it; 12 kinds of bad value refused on create and on change; nothing saved on refusal; change audited; reset to default; short name only; secondary without primary refused; the app cannot call it.
- Kit: byte-identical to POS's (`diff -rq`).

### 13.5 Files changed (Transport only)

| Area | Files |
|---|---|
| Server | `backend/models/brand.go` (new), `backend/models/business.go`, `backend/migrations/0036_business_brand.sql` (new), `backend/controllers/platform_brand.go` (new), `backend/controllers/provision.go`, `backend/controllers/login.go`, `backend/controllers/platform_audit.go`, `backend/routers/platform.go`, `backend/modules/registry.go`, `backend/routers/login.go` (comment), `backend/routers/brand_test.go` (new) |
| Console | `superadmin-web/src/brand/branding.ts` (new), `pages/business/BusinessWizard.tsx`, `pages/business/OverviewTab.tsx`, `pages/BusinessDetailPage.tsx`, `pages/business/BrandingTab.tsx` (now only the logo checks; the old Logo dialog is replaced by the Branding step), `api/types.ts`, `api/platform.ts`, `ui/Status.tsx`, `styles.css` (step-bar override and unused logo-preview style removed; dialog scrollbars hidden), `test/screens.test.tsx` |
| App | `src/theme/brand.ts` (new), `src/core/types/auth-types.ts`, `src/ui/controls.tsx`, `src/ui/fields.tsx`, `src/ui/gradient.tsx`, `src/ui/tab-shell.tsx`, `src/features/invoices/document/invoice-html.ts`, `invoice-pdf.ts`, `document-screen.tsx`, `src/features/invoices/share-invoice-sheet.tsx`, `test/brand.test.ts` (new) |

### 13.6 Remaining issues

1. **A non-image file named `.png` is ignored without a message.** This is the kit's behaviour, and POS behaves the same way. The kit wasn't changed, because it must stay identical to POS's. The server also refuses such a file from its contents.
2. **The palette taken from a logo can give a hard-to-read secondary colour.** The kit flags it ("Hard to read · fix"), as POS does.
3. **Scrollbars are hidden only inside console dialogs.** POS hides them everywhere; the rest of the console still shows thin ones. Left alone, because it is outside this modal.
4. **The app and the invoice PDF weren't seen on a phone.** No device or emulator was available (NOT TESTED). The logic is unit-tested and the session was checked through the API.
5. **Removing the logo also marks the colour rows "changed" in Review.** The kit takes the logo out of the header arrangement, which is part of the brand. POS marks its theme rows the same way.

### 13.7 Test data

- **"QA Brand Test"** (id 7, code `qa-brand-test`, staff `qa.brand1@qa-demo.test`) was created in `cloudhouse_transport_test` for this check, and left active. Its logo is the generated `qa-logo.png`.
- QA test business 3 got two audit entries "Changed branding" (set, then back to the default). Its brand is the default again.

### 13.8 Screenshots

All in `C:\Users\Gopika krishna S\AppData\Local\Temp\claude\s\602670254163\scratchpad\qa\`:

| Set | Folder | Contents |
|---|---|---|
| Before, POS | `nb_pos1`, `nb_pos1b` | Every step of POS's modal |
| Before, Transport | `nb_tr1` | Every step of Transport's modal before the changes |
| After, create | `brand_tr1` | `a1-business-empty/filled`, `a2-branding-empty`, `a2-branding-too-big`, `a2-branding-logo`, `a2-colour-picker`, `a2-branding-final`, `a3-sections`, `a4-staff`, `a5-review`, `a6-list` |
| After, persistence | `brand_tr2` | `b1-overview`, `b2-edit-branding` |
| After, remove and replace | `brand_tr3` | `c1-after-remove`, `c2-after-replace` |
| Scrollbar fix | `sb` | `t-branding-after-fix` |

The scratchpad can be cleared by a reboot. Copy the folders out if you want to keep them.

### 13.9 POS untouched

- The MD5 manifest of all 3,573 POS files is identical to the baseline.
- No POS file is newer than this round's launch marker.
- `git status` is clean; branch `feature_superadmin`, HEAD `2fc6fed`.
- The POS kit was only read: it was compared with `diff`, and POS's adapter and wizard were read with `grep` and `sed`.

---

## 14. New Business modal: second cross-check (2026-12-24)

All five steps were captured again in both consoles at 1440×900, and each step's layout dump was diffed (elements, labels, sizes and positions). POS ran in demo mode on 5199. Transport's console was the dev server already running on 5173; it serves this repo's current code, was not started by me, and was left running.

### 14.1 Results

| Step | Result | Status |
|---|---|---|
| Frame (all steps) | 720×720 at (360,90), body 718×571, the same title and footer | PASS |
| 1 Business | Same order: name and code, then short name and subtitle, then Transport's own fields. **New difference:** Transport put a red "*" after required labels; POS marks none. | **FIXED**: the star is removed (the shared form fields). The inputs stay `required` and missing values are still named under the field. |
| 2 Branding | 41 of 46 element boxes pixel-identical. The other 5 differ only in their text: step 4's name and the three font names (Arimo / System / Serif against Jakarta / Inter / System). | PASS |
| 3 Sections | Same layout; Transport's modules; "Lets staff add and manage other staff in the app." | PASS |
| 4 First staff | Name, Email, Phone (POS: Email, Password). Decided in the role round. | PASS (intended) |
| 5 Review | **Two new differences:** POS has (a) a note at the top and (b) "Reason (optional)" under the rows. It also has (c) "Start this business's first desktop build". | **(a), (b) FIXED**: (c) stays out, because Transport has no desktop installers (audit #13). |
| Cancel | Closes the modal | PASS |

### 14.2 The Review note and the optional reason

- **The note.**
  - Creating: "Creating the business also creates its settings, expense categories, modules and first staff login, all in one go."
  - Editing: POS's own texts, "Nothing has been changed yet. Go back to a step to make an edit." or "Only the marked rows will be written. Each is a separately audited action."
- **The reason.**
  - The field is the kit's own `ReasonField`, the same one POS uses.
  - A wizard save can be several changes: create, profile, locale, modules, brand, logo upload or removal. The console sends the reason once with each change of that save, as the `X-Audit-Reason` header. Reads made meanwhile don't carry it, and it is cleared when the save ends, even after a failure.
  - The server's audit writer records it on every audit row of the request, unless the action has its own reason. Spaces are tidied, the length is capped at 500, and any text is allowed (it is sent percent-encoded).
  - The header is added to the CORS allow-list for production.
- **Browser test (QA Brand Test).** Editing, Backing → Light, then Review: the note read "Only the marked rows will be written…". The reason "Client asked for a white pad behind the logo ✓" was typed, then Save, which showed the toast "Business details saved". The Activity log shows "Changed branding … Client asked for a white pad behind the logo ✓". **PASS**

### 14.3 A mistake corrected during this round

Running a code formatter on `BusinessWizard.tsx` rewrote the whole file in a style this project doesn't use (2 spaces, semicolons).

- **How it was restored.** The file was rebuilt from the committed version, which is exactly where this session started, by replaying my scripted edits.
- **How it was checked.** The rebuilt file was compared with the formatter's output, both passed through the same formatter in scratch copies. They are identical apart from this round's additions.
- **The result.** The original formatting (tabs, no semicolons) is back. The reformatted copy is kept at `C:\Users\Gopika krishna S\AppData\Local\Temp\claude\s\602670254163\scratchpad\BusinessWizard.prettier-backup.tsx`.

### 14.4 Checks

- Console `npm run check`: **74/74 tests** (new: the reason goes only with changes, is encoded, and is cleared after a save, even a failed one; the Review note in create and edit; the reason field is shown), build OK.
- Backend: every package passes (new `TestWizardAuditReason`: recorded, tidied, capped at 500 characters, absent when not given).
- The kit is byte-identical to POS's.
- POS: 3,573 files identical to the baseline, git clean, `feature_superadmin` / `2fc6fed`, nothing newer than this round's marker.

### 14.5 Files changed in this round

- `superadmin-web/src/ui/Form.tsx` (no required star)
- `superadmin-web/src/styles.css`
- `superadmin-web/src/api/client.ts` (`withAuditReason`)
- `superadmin-web/src/pages/business/BusinessWizard.tsx` (Review note, reason)
- `superadmin-web/src/test/rules.test.ts`
- `superadmin-web/src/test/screens.test.tsx`
- `backend/controllers/platform_audit.go` (`AuditReasonHeader`)
- `backend/routers/route.go` (CORS)
- `backend/routers/brand_test.go`

### 14.6 Screenshots

All in `C:\Users\Gopika krishna S\AppData\Local\Temp\claude\s\602670254163\scratchpad\qa\`:
- `x_pos/` (P1–P5)
- `x_tr/` (T1–T5, `T1-business-nostar`)
- `reason/` (`d1-review-reason`, `d2-activity`)

### 14.7 Step 1 alignment (reported from your screenshots)

**Problems:**
- Time zone and Invoice prefix each sat alone in a half-width row.
- The tax fields came after the folded owner contact.
- Business name had no hint beside Code's two-line hint.

**FIXED** in `superadmin-web/src/pages/business/BusinessWizard.tsx`. Measured in the browser at 1440×900, every pair starts at the same height:

| Mode | Rows |
|---|---|
| Create | Business name / Code (y 233) · Short name / Subtitle (342) · Country / Time zone (475) · Currency / Invoice prefix (572) · Tax name / Tax number label (669) · Owner contact, folded, last as in POS |
| Edit | Business name / Code · Short name / Subtitle · Country / Currency · Time zone, full width · Owner contact |

Other changes:
- Business name has a hint like POS's: "Shown in the app, on invoices and in this console."
- Invoice prefix shows what it produces: "Numbers invoices as INV-YYYY-0001".

Console check: **74/74 tests**, build OK.

Screenshots in `C:\Users\Gopika krishna S\AppData\Local\Temp\claude\s\602670254163\scratchpad\qa\align\`:
- `e1-step1-top`
- `e2-step1-bottom`
- `e3-edit-step1`

**Owner contact section (follow-up):**
- **Problem:** Contact phone sat alone in a half-width row.
- **FIXED:** Contact person and Contact phone now share a row, in POS's order. Contact email and Address each take a full row.
- **Measured:** person and phone both at y 495, width 316; email at y 564 and address at y 633, both width 644.
- **Checks:** 74/74 tests.
- **Screenshot:** `C:\Users\Gopika krishna S\AppData\Local\Temp\claude\s\602670254163\scratchpad\qa\align\f1-contact.png`.

### 14.8 Third cross-check: automated alignment check on every step

An alignment script ran in the browser on every state of the modal. It looks for:
- a field alone in half a row
- labels or inputs that don't line up
- sideways scroll
- clipped text
- different input heights

Transport states checked:
- Create, at 1440, 800 and 390 widths: step 1, contact section, step 1 errors, Branding, Sections, First staff, First staff errors, Review.
- Edit, at 1440: the same steps.

The same script ran on POS as a baseline.

| Item | Result |
|---|---|
| First staff step: Phone alone in half a row (1440 and 800) | **FIXED**. Name and Phone now share a row, and Email (the sign-in) has its own full row, the same as the owner contact section. |
| After Next with errors, the first red field could be scrolled out of sight (e.g. Business name when the contact section is open and scrolled down) | **FIXED**. The modal now scrolls the first red field into view and puts the cursor in it. Checked in the browser: Business name and staff Name are both visible and focused. Covered by a test. |
| All other Transport states | **PASS** (0 issues) |
| Branding pane at 800 and 390 widths | **PASS**. Checked by eye; it stacks the same way as POS. |
| POS baseline | POS's own step 1 shows a field alone in half a row ("Staff seats", "Low-stock alert email"). Transport has none. |

Checks:
- Console: **74/74 tests**, build OK.
- POS untouched: 3,573 files identical, git clean on `feature_superadmin` at `2fc6fed`, kit identical.

Screenshots in `C:\Users\Gopika krishna S\AppData\Local\Temp\claude\s\602670254163\scratchpad\qa\xcheck\`:
- `h-error-in-view`
- `h-staff`
- `h-staff-errors`
- `g-C800-s2-branding`
- `g-C390-s2-branding`
