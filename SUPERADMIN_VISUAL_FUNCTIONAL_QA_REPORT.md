# Super Admin Console: visual and functional QA report

Date: 2026-12-23 (first round and the closure round, section 12). Reference: the POS Super Admin Console (`C:\Users\Gopika krishna S\Downloads\POS`, read-only). Tested: CloudHouse Transport's console (`superadmin-web/`) against its backend (`backend/`, port 8095, database `cloudhouse_transport_test`).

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
| Plans | Opened | Opened (empty, then with plans) | **PASS**: same frame, toolbar and table. Columns follow each product's billing model. |
| Packages | Opened | none | N/A: Transport has no packages (audit #14 group). |
| Messaging | Opened | none | N/A. |
| Audit Log | Opened, scrolled | Opened, scrolled | **PASS**. The toolbar sits flush in the frame exactly as in POS; last round's inset (#57) was reverted. |
| My account | none | Opened | N/A for POS. Transport: **PASS** (section 4). |
| Phone (390px): businesses | Captured | Captured | **PASS**: the same card layout (name and toggle, then plan · status · renewal). |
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
| P1–P7 | Plans | + New plan with empty fields (two messages); created "QA Plan"; edited the price 150 → 175; duplicated as "QA Plan Copy"; archived (Archived, toast, under 0.3s); restored; deleted (reason required, then "deleted"); searched "copy" | **PASS** |
| S1 | Demo period | 7 → 8 saved (reopening shows 8; audit entry with reason) then back to 7; without a reason the browser's "Please fill out this field" (same as POS); 0 days ("Days must be between 1 and 365"); Cancel keeps the value | **PASS** |
| S2 | DevTools PIN | Set PIN with "12" ("PIN must be 6 digits"); 246810 saved (masked, Show/Copy, "Updated …") | **PASS**. **Note:** the dev database now has a DevTools PIN (246810) |
| D1–D6 | Demo businesses | Empty Demo tab ("No demo businesses here"); + New demo (5 steps, "QA Demo Movers is ready"); Extend by 3 days with a reason (the audit shows the new end date); Convert to production (moved to Production) | **PASS**. As in POS, these kit dialogs close without a toast |
| A1–A2 | Audit Log | Search "QA Test" (matching entries); the action filter lists every logged action; picking "Suspended business" filters to that entry | **PASS** |
| C1–C2 | My account | Empty ("Enter your current password", "at least 12 characters"); short password; mismatch ("do not match"); wrong current password ("Current password is incorrect", an expected 400). The real password was **not** changed | **PASS** |
| B1 | Change plan | Actions › Change plan opens the Billing window (subscription, charges, history); closed | **PASS** (opened only; no plan assigned) |
| X1–X4 | Export and deletion | Export all data with a reason (Ready, 12.7 KB, Download); Archive (reason, Archived, toast; menu now shows Restore); Schedule permanent deletion with empty fields (three messages), then with the code, password and reason ("Deletion scheduled", confirmable from Jan 22, 2027); Cancel deletion ("Nothing was deleted", history updated) | **PASS** (layout **FIXED**, #67) |
| L1–L3 | Sign out / sign in | Sign out → `/login`; `/plans` while signed out → `/login`; empty form (two messages); wrong password ("Wrong email or password", an expected 401); real password → Businesses | **PASS** |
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
| 64 | Actions menu grouping and colours differed from POS | Plain group (plan, demo steps, Suspend/Reactivate/Restore, Rebuild, Export data), one divider, then a red group (Archive, Delete permanently) | `superadmin-web/src/pages/BusinessDetailPage.tsx` |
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
| Assigning a plan, recording payments and charges | **NOT TESTED** in the browser | The window was opened only. These are covered by integration tests from earlier rounds. |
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
| 41 | One Billing window against POS's separate Change plan, Record payment and Add charge windows | Split it if exact likeness is the goal. It's the largest change of the five |
| 24 | Owner-email step in the edit wizard | Needs a new server endpoint: no endpoint can change a user's email today |
| 23 | Plan field in the edit wizard | Decide together with #41 |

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
| QA Plan (ID 1) | Active, AED 175 | Offered in Change plan and the wizard's plan list | Left. Archive it from Plans when no longer needed |
| QA Delete Target (IDs 4, 5, 6) | **Deleted** by the test; only their deletion records, export history and audit entries remain, as designed | None | n/a |

Nothing in this table was changed or deleted in the closure round.

### 12.9 Remaining limitations after the closure round

1. **POS's real backend: BLOCKED.** It runs migrations and writes on startup, so POS was compared only through its built-in demo mode. Anything that depends on POS's server (real data, server-side errors) was not compared.
2. **Five open decisions** (#40, #53, #41, #24 and #23) are waiting on you; see 12.1.
3. **Accent hue.** Transport's violet against POS's pink is the only visual difference in interaction states (#53).
4. **At 360px and narrower, both consoles scroll sideways** because of the kit's tab row and 320px panels (#70). This is shared kit behaviour, left as in POS.
5. **The mobile app wasn't tested** (support sign-in with a code, Developer tools with the PIN), because no phone or emulator was available.
6. **Only headless Chrome** (with phone emulation) was used; no real phones, Safari or Firefox.
7. **Change plan's plan assignment, payments and charges** were not driven in the browser; integration tests cover them.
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
