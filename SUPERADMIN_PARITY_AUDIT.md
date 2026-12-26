# Super Admin Console parity audit: POS vs CloudHouse Transport

Date: 2026-12-23.

**Reference (read-only):** `C:\Users\Gopika krishna S\Downloads\POS`, module `pos-application/src/modules/superadmin/`. Below this is shortened to `POS:`.

**Update 2026-12-24: Plans removed from Transport.** On request, Transport no longer has plans: no Plans page, no plan in the New business wizard, no Change plan, no plan limits on modules or users. A business's subscription now carries its own price, currency, cycle and grace period, set in the Billing window (Actions › Billing). Migration `0037_remove_plans.sql` dropped the plan tables and columns. Rows below about POS's plans describe the POS reference only; on the Transport side they are marked **Removed**.

**Development project:** this repository.
- Console: `superadmin-web/src/`, shortened to `SA:`.
- Server: `backend/`.

## How it was checked

- **Source inspection:** both consoles were read side by side. This covered routes, shell, pages, dialogs, the shared kit and the console stylesheets.
- **Kit identity:** `superadmin-web/src/kit/` is the shared console kit. `diff -rq` shows it is byte-identical to `POS:kit/`.
- **Automated tests:**
  - Console Vitest: tsc, 67 tests, Vite build.
  - Mobile: Jest (117 tests), tsc and ESLint.
  - Go: build, vet and unit tests, plus server-level integration tests against PostgreSQL.
- **Live API smoke test:** a running backend was called on port 8095.
- **Headless browser (alignment round):** the running console (Vite on 5173, backend on 8095) was opened in headless Chrome. Twenty screens and dialogs were captured at 1440×900 and at a 390px phone width, then captured again after the fixes. Elements were measured with `getComputedStyle` and `getBoundingClientRect`.
- **Not done:** no testing on a real phone or tablet, and no manual clicking through flows in a visible browser.
- **POS untouched:** every POS file was MD5-fingerprinted before the work (3,573 files, excluding `node_modules`) and again after. The two lists are identical.

## Sections audited (22)

Login · shell (sidebar, top bar, summary cards) · Businesses toolbar · Production/Demo tabs · Businesses table · New business wizard · business page toolbar and identity · Actions menu · Overview tab · Activity log tab · Users tab · Support access tab · Login as · Features · Demo period / Extend / Convert · DevTools PIN · Rebuild · Billing · Packages · Messaging (WhatsApp, SMS & email) · Audit Log · My Account · feedback (toasts, errors, empty and loading states) · console stylesheet (alignment).

## Differences

Each row gives:
- **Section**
- **POS ref** and **Transport ref** (file, component or route)
- **Type:** Missing, Extra, Different or Incomplete
- **UI / Workflow / Functional difference:** what was different
- **Correction:** what was or should be changed
- **Prio:** C (critical), H (high), M (medium) or L (low)
- **Status:** Fixed, Pending, or N/A (not applicable to Transport)

### Shell, login and navigation

| # | Section | POS ref | Transport ref | Type | UI / Workflow / Functional difference | Correction | Prio | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | Top bar user | `POS:components/SuperadminShell.tsx` (shows `session.email`) | `SA:layout/Shell.tsx` | Different | Transport showed the admin's name instead of the email. | Show the email, as POS does. | L | Fixed |
| 2 | Top bar user link | same | same | Extra | The user chip links to My Account; POS's chip is not a link. | Kept. Platform admins must be able to change their own password, and POS has no account page. | L | N/A (Transport need) |
| 3 | Sidebar: Packages | `POS:pages/PackagesPage.tsx` | none | Missing | POS packages define a shop's business type, sections and fields. | None. Transport has one business type, and modules are chosen per business. | M | N/A |
| 4 | Sidebar: Messaging | `POS:pages/WhatsAppPage.tsx` | none | Missing | Platform-sent WhatsApp/SMS/email usage and invoicing. | None. Transport does not send messages on a business's behalf; the phone app shares invoices through the user's own apps. | M | N/A |
| 5 | Sidebar: POS's Plans entry | `POS:` "Plans" | `SA:` none | Removed | Transport has no plans. | The Plans & Tiers entry and the `/plans` route were removed with the plan feature. | L | Removed |
| 6 | Summary cards | `POS:` Businesses · Active · Suspended · Plans | `SA:` Businesses · Active · Suspended · Active users | Different | The 4th card counts active users. | Transport has no plans to count, so the 4th card is always Active users. | L | N/A (Transport need) |
| 7 | Support banner | none | `SA:pages/support/SupportSessions.tsx` | Extra | A banner while you have an open login-as session. | Kept: Transport support sessions last up to 60 minutes and must stay visible. | L | N/A (Transport need) |
| 8 | Login: captcha | `POS:components/TurnstileWidget.tsx` | `SA:pages/LoginPage.tsx` | Missing | POS uses a Cloudflare Turnstile captcha. | None. No Turnstile is set up for Transport; sign-in is rate-limited on the server instead. | L | N/A |
| 9 | Login: notice and footer | `POS:pages/SuperadminLoginPage.tsx` | `SA:pages/LoginPage.tsx` | Extra | A session-expired notice, and a longer footer text. | Kept. They are in your staged version. | L | N/A (your fix) |
| 10 | My Account page | none | `SA:pages/AccountPage.tsx` | Extra | Change-password page for the platform admin. | Kept (see #2). | L | N/A (Transport need) |

### Businesses list

| # | Section | POS ref | Transport ref | Type | UI / Workflow / Functional difference | Correction | Prio | Status |
|---|---|---|---|---|---|---|---|---|
| 11 | Toolbar | `POS:pages/BusinessesPage.tsx`: Search · DevTools PIN · Demo period · App sign-up · Rebuild all · + New business/demo | `SA:pages/BusinessesPage.tsx` | Missing | DevTools PIN and Rebuild all were missing. | Added in POS order, with real Transport behaviour (#12, #13). | H | Fixed |
| 12 | DevTools PIN | `POS:components/DevtoolsPinDialog.tsx`, server `devtools_pin.go` | `SA:pages/business/ToolbarDialogs.tsx`, `backend/controllers/platform_devtools.go` | Missing | None remaining. | The kit's PIN window (6 digits) and a platform-wide PIN. The phone app's hidden Developer tools screen checks it through a public endpoint limited to 5 tries a minute. | H | Fixed |
| 13 | Rebuild all | `POS:components/DesktopBuildModal.tsx` (desktop installers) | `SA:pages/business/ToolbarDialogs.tsx`, `backend/controllers/platform_rebuild.go` | Different | Transport has no per-business installer. | Same window flow, using the kit's progress cards. Transport's rebuild re-derives every invoice's paid amount and status from its payments, one business after another, and each run is audited. | H | Fixed (adapted) |
| 14 | App sign-up | `POS:components/SignupSettingsDialog.tsx` | none | Missing | Self-service sign-up with Razorpay payments and SMTP. | None. Transport has no self-service sign-up or online payments. | M | N/A |
| 15 | Status filter | none | `SA:pages/BusinessesPage.tsx` | Extra | A status dropdown: active, suspended, archived, pending deletion, all. | Kept. Transport has archive/restore and scheduled deletion, which POS does not, and archived businesses are hidden by default. | M | N/A (Transport need) |
| 16 | Paging | POS loads the whole list and searches in the browser | `SA:` server paging and search, with the kit's TablePager | Different | A pager appears under the table when there are more than 10 businesses. | Kept: server-side paging scales. The pager is the kit's own component. | L | N/A (Transport need) |
| 17 | Table columns | `POS:` Business · Code · URL · Plan (package · price) · Status · Seats ("1 admin + N staff") · Renewal · [Demo] · Active | `SA:` Business · Code · Subscription (price, or currency · zone) · Status · Seats · Renewal · [Demo] · Active | Different, Extra and Missing | Usage and Last sign-in were extra; Seats was missing. | Usage and Last sign-in removed. Seats added. Transport's third column is Subscription: "Subscribed" with its price, or "Not billed" with the locale (server sends `subscribed` and `subscription_price/currency/cycle/period_end`). | H | Fixed |
| 18 | URL column and sign-in link | `POS:` URL column with copy buttons | none | Missing | Sign-in link per shop. | None. Transport users sign in on the phone with their email; there is no per-business URL. | M | N/A |
| 19 | Row switch and dialog | POS switch → suspend/reactivate dialog with reason | `SA:` same, using LifecycleDialog | Same | — | — | — | — |
| 20 | Deletion chip | none | `SA:` "Deletion scheduled" chip | Extra | Shown on rows waiting for deletion. | Kept (#40). | L | N/A (Transport need) |

### New business wizard

| # | Section | POS ref | Transport ref | Type | UI / Workflow / Functional difference | Correction | Prio | Status |
|---|---|---|---|---|---|---|---|---|
| 21 | Step names | `POS:components/BusinessWizard.tsx`: Business · Branding · Sections · Administrator / Owner login · Review | `SA:pages/business/BusinessWizard.tsx`: … · Modules · Business Admin · Review | Different | Step labels differed. | Renamed to Sections and Administrator. The review row label now reads Administrator. | M | Fixed |
| 22 | Plan in the first step | `POS:` Package + Plan selects in the Business step | `SA:` none | Removed | Transport has no plans; a business is created without billing terms. | The wizard's Plan select and the server's `plan_id` were removed. Billing is set up afterwards in Actions › Billing. | H | Removed |
| 23 | Plan change while editing | `POS:` the wizard changes the plan on edit and asks for a reason | `SA:` none | Removed | Transport has no plans. | Nothing to change: the subscription's price is changed in Actions › Billing, with a reason. | M | Removed |
| 24 | Owner login step while editing | `POS:` "Owner login" step changes the owner's email | `SA:` no admin step while editing | Missing | Owner changes are made in the Users tab (reset password, roles, add admin). | Overview's "Owner login → Change" opens the Users tab. A wizard step would need a new server endpoint. | M | Pending |
| 25 | Package, business type, seats, Shopify, credit, languages | `POS:` wizard fields | none | Missing | POS-specific shop setup. | None. These are POS domain concepts. Transport's equivalents are currency, time zone, tax labels and invoice prefix. | L | N/A |

### Business page

| # | Section | POS ref | Transport ref | Type | UI / Workflow / Functional difference | Correction | Prio | Status |
|---|---|---|---|---|---|---|---|---|
| 26 | Identity mark | `POS:` kit DetailIdentity: logo, or a square in the brand colour | `SA:pages/BusinessDetailPage.tsx` (Identity) | Different | With no logo, Transport drew a lettered mark of a different size. | Now the kit's `sa-ident-mark` square in the default brand colour. | M | Fixed |
| 27 | Identity: open sign-in link | `POS:` external-link icon | none | Missing | The copy button copies the business code instead of a link. | None (#18). | L | N/A |
| 28 | Toolbar buttons | `POS:` Login as… · Edit details · Features · Actions | `SA:` same | Same | — | — | — | — |
| 29 | Actions menu | `POS:` Change plan · Add sub-shop · Extend/Convert demo · Suspend/Reactivate · Clear data · Regenerate key · Delete | `SA:` Billing · Extend/Convert · Suspend/Reactivate/Archive/Restore · Rebuild · Export data · Delete permanently | Different | Sub-shops, Clear data and Regenerate key don't exist in Transport. Archive/Restore and Export are Transport's own. Rebuild sits here because POS's place for it, the "Desktop app" card, doesn't exist. | Kept as the adapted set. | M | N/A (Transport need) |
| 30 | Tabs | `POS:` Overview · Activity log · WhatsApp · SMS & email | `SA:` Overview · Users · Support access · Activity log | Different | Order differed; the channel tabs don't apply. | Reordered to Overview · Activity log · Users · Support access, so the shared tabs sit where POS has them. | M | Fixed |
| 31 | Overview stats | `POS:` Seats in use · Staff logins · Renews / expires | `SA:` Users · Customers · Invoices · Last sign-in | Different | Four different cards. | Now POS's three: active users (Transport has no user limit), active staff, and the subscription end date (Expired / next renewal / Not billed). | H | Fixed |
| 32 | Overview alerts | none | `SA:` status and demo-ended warning boxes | Extra | Boxes above the stats. | Removed. Status shows in the identity row, and the demo chips in the toolbar, as in POS. | M | Fixed |
| 33 | Subscription panel | `POS:` Current plan: Plan (Change) · Price · Renews / expires (Change) · Seats (Add/Correct) · Package · Extra seat fee | `SA:` Subscription: Price (Change) · Renews / expires · Seats | Different | Transport has no plan, package or seat fee. | Price (Change → Billing) · Renews / expires (with "(expired)" and a status chip when not active) · Seats ("N staff in use"; Manage → Users tab). | H | Fixed |
| 34 | Business details panel | `POS:` Legal name · Short name · Owner login (Change) · Contact · Phone · … · Country · Languages · Address · Brand colours · Modules (Change) · … · Created | `SA:` Legal name (Change) · Code · Contact · Email · Phone · Address · Country · Currency·zone · Logo · Modules · Status · Access · Created | Different | Extra Code, Status and Access rows, and a Change link on Legal name; Owner login missing. | Now Legal name · Owner login (first active admin; Change → Users tab) · Contact · Phone · Email · Country · Currency · time zone (in POS's Languages place) · Address · Logo (in POS's Brand colours place) · Modules (Change) · Created. | H | Fixed |
| 35 | Sub-shops panel | `POS:` sub-shops list | `SA:` "Invoice & tax" panel | Different | Transport has no branches; invoice and tax settings take that place. | Kept. | M | N/A (Transport need) |
| 36 | Activity log tab | `POS:` the kit's ActivityTable on its own | `SA:` hand-built table with an Action filter | Different and Extra | An extra filter bar and a different table. | Now the kit's ActivityTable with the business's latest 100 actions, without a filter bar. | M | Fixed |
| 37 | Users tab | none | `SA:pages/business/UsersTab.tsx` | Extra | Add a user, activate/deactivate, change role, reset password. | Kept. POS manages staff in the shop app; Transport needs console-side user management for its phone-only businesses. | M | N/A (Transport need) |
| 38 | Support access tab | none | `SA:pages/support/SupportSessions.tsx` | Extra | History of login-as sessions, with end controls. | Kept: support sessions are long-lived and audited, and the business sees them too. | M | N/A (Transport need) |
| 39 | Login as | `POS:components/LoginAsModal.tsx`: list → one click opens the shop in a new tab | `SA:pages/support/LoginAsDialog.tsx` | Different and Extra | Earlier: extra "Acting as", Access switch, Reason box and code button. | Now POS's window: one "Login as" per person and a Close button. The click creates a read-only session at once and shows the one-time code for the phone, because Transport has no web app to open in a tab. Migration 0034 allows read-only sessions without a reason. | C | Fixed |
| 40 | Delete | `POS:` BusinessActionModal "delete": type the code + reason, deleted at once | `SA:pages/business/DangerTab.tsx` | Different | Transport: archive first → export → schedule (code, reason, password) → 30-day wait → confirm (code, password). | Kept, because it is a safety rule. You were asked whether to simplify it and haven't answered yet. | H | Pending (your decision) |
| 41 | Change plan | `POS:` BusinessActionModal "tier": a plan select + reason | `SA:pages/billing/BillingTab.tsx` (Actions › Billing) | Removed | Transport has no plans. | The Billing window sets up the subscription or changes its price, currency, cycle and grace period (with a reason), and holds its status, charges and payments. | M | Removed |
| 42 | Features | `POS:components/BusinessFeaturesDialog.tsx` | `SA:pages/business/FeaturesDialog.tsx` | Same pattern | Switches saved at once. POS's delivery, recipes, QR, stitching and mail extras don't exist in Transport. | — | L | N/A |
| 43 | Demo dialogs | `POS:components/DemoDialogs.tsx` | `SA:pages/business/DemoDialogs.tsx` | Same | Both use the kit's DemoControls. | — | — | — |

### Audit Log, feedback

| # | Section | POS ref | Transport ref | Type | UI / Workflow / Functional difference | Correction | Prio | Status |
|---|---|---|---|---|---|---|---|---|
| 44 | POS's Plans page | `POS:pages/PlansPage.tsx`, `components/PlanEditorDialog.tsx` | `SA:` none | Removed | Transport has no plans. | Transport's Plans page, its route and the server's plan API were removed. | M | Removed |
| 45 | Audit Log page | `POS:pages/AuditLogPage.tsx`: search + Action filter → kit ActivityTable → "Page X of Y · Previous · Next" | `SA:pages/ActivityPage.tsx` | Different | Hand-built table, an IP line under the actor, the business as a link, and the kit's TablePager instead of Previous/Next. | Now POS's structure: the kit's ActivityTable fed one server page of 50, and POS's Previous / Next bar. | H | Fixed |
| 46 | Feedback | POS: sonner toasts for results, `sa-error` text for errors | `SA:ui/toast.tsx`, `SA:ui/Feedback.tsx` | Different | Transport used filled `.alert` boxes for errors, warnings and notes in about 20 places. | Toasts were added earlier. `Alert` now renders POS's patterns: red `sa-error` text for errors, `sa-modal-note` for notes, `sa-modal-note danger` for warnings. | M | Fixed |

### Alignment and styles

| # | Section | POS ref | Transport ref | Type | UI / Workflow / Functional difference | Correction | Prio | Status |
|---|---|---|---|---|---|---|---|---|
| 47 | Panel headings | kit `.sa-panel h3` (15px, 12px below) | `SA:styles.css` `.sa-content h3` (14px, 10px below) | Different | Same specificity and loaded later, so every panel heading was smaller and tighter than in POS. | Transport's rule moved under `:where(.sa-content)`, so the kit wins. | H | Fixed |
| 48 | Buttons | kit `.sa-btn` (inline-block) | `SA:styles.css` `.sa-btn { display: inline-flex }` | Different | Changed every button's box and baseline alignment in toolbars and table cells. | Now applies only to a button showing the busy spinner (`:has(.sa-btn-spin)`). | H | Fixed |
| 49 | Dialog text | kit base 16px | `SA:styles.css` `.sa-modal .sa-modal-body { font-size: 13.5px }` | Different | Text in every dialog was smaller than in POS. | Removed. | M | Fixed |
| 50 | Wizard step rail | kit `.sa-step` (labels shrink, connectors take the spare width) | `SA:styles.css` override | Different | Changed the rail's spacing. | Removed; the kit's rail is used as in POS. | M | Fixed |
| 51 | Field errors | kit `.sa-error` 13px | `SA:styles.css` `.sa-field .sa-error` 12px | Different | Smaller error text. | Removed. | L | Fixed |
| 52 | Small button | none | `.sa-btn.small` (12.5px, larger than the kit button) | Extra | Used on the one-time password copy button. | Removed; it is a normal kit button now. | L | Fixed |
| 53 | Accent colour | `POS:styles/superadmin.css` sets a pink `--sa-brand` | `SA:` the kit's default violet | Different | Brand accent colour. | Not changed: pink is POS's own brand colour. Transport's brand colour is your decision (raised before). | M | Pending (your decision) |
| 54 | Ground reset | `POS:styles/superadmin.css` `@layer sa-reset` | none | Missing | POS needs it to undo Tailwind. | None. Transport doesn't load Tailwind, so the kit's ground applies directly. | L | N/A |
| 55 | Transport-only screens | none | `.steps` (deletion steps), `.logo-preview`, `.one-time` (password box), `.danger-zone` | Extra | Styles for screens POS doesn't have. | Kept; they are drawn with the kit's tokens. | L | N/A (Transport need) |


### Alignment, checked in a browser (second round)

| # | Section | POS ref | Transport ref | Type | UI / Workflow / Functional difference | Correction | Prio | Status |
|---|---|---|---|---|---|---|---|---|
| 56 | Wizard step rail | kit `.sa-step` (shrink, no grow); same in POS | `SA:kit` | Different (kit defect, also in POS) | Each step lost 1–2px, so every label was cut ("Brandi…", "Sectio…", "Administra…") while the rail had about 190px spare. | `SA:styles.css`: the steps after the first may grow, so the connectors take the spare width, as the kit's own comment intends. Labels now show in full. | M | Fixed |
| 57 | Audit Log toolbar | `POS:pages/AuditLogPage.tsx` (toolbar inside `.sa-table-wrap`); same in POS | `SA:pages/ActivityPage.tsx` | Different (kit defect, also in POS) | The search box and Action list sat on the table frame with no inset. | Reverted in the QA round: the live POS render shows the same flush toolbar, so it is POS's own layout, not a defect. Transport matches POS again. | L | N/A (parity) |
| 58 | Overview › Invoice & tax | none (Transport-only panel) | `SA:pages/business/OverviewTab.tsx` | Different | The full-width panel's value column started at 38% of its own width, about 220px right of the panels above. | `sa-kv-full` class: on wide screens its label column is set to a half panel's 38%. Values now line up at the same x as the Subscription panel's. | L | Fixed |
| 59 | Businesses list on a phone | kit card rows rely on POS's full-width URL cell to break the line | `SA:pages/BusinessesPage.tsx` (no URL column) | Different | At 390px the name cell shrank to 0 width, and the business name stacked one letter per line. | `SA:styles.css`: below 860px, an empty full-width item breaks the line where POS's URL cell does. Demo Extend/Convert go last. Card now shows name + toggle, then subscription · status · renewal. | H | Fixed |
| 60 | Shell on tablet and phone | kit `.sa-shell` (one column, `min-height: 100vh`); same in POS on short pages | `SA:kit` | Different (kit defect, also in POS) | On a short page the grid gave the spare height to the sidebar, and the nav pills grew to about 144px. | `SA:styles.css`: below 900px, `grid-template-rows: auto 1fr`, so the content row takes the spare height. | M | Fixed |
| 61 | Top bar "Sign out" | kit `.sa-shell button { font: inherit }` outranks `.sa-btn` | identical markup | Identical | Sign out renders at 16px, larger than toolbar buttons. | None: POS renders it the same way. | L | N/A (parity) |
| 62 | Features and Rebuild dialogs | `POS:BusinessFeaturesDialog`, kit `RebuildModal` are `wide` (fixed 720px height) | identical | Identical | Tall dialogs with empty space under short content. | None: same in POS. Rebuild fills the space with its per-business progress. | L | N/A (parity) |
| 63 | Detail page details | kit `BackButton`; POS "Staff logins" stat has no sub-line | identical | Identical | The back button is larger than the action buttons, and the Staff logins number sits lower than its neighbours. | None: same in POS. | L | N/A (parity) |


### Found by hands-on QA against the live POS render (third round)

See `SUPERADMIN_VISUAL_FUNCTIONAL_QA_REPORT.md` for how both consoles were run and tested.

| # | Section | POS ref | Transport ref | Type | UI / Workflow / Functional difference | Correction | Prio | Status |
|---|---|---|---|---|---|---|---|---|
| 64 | Business page › Actions menu | `POS:pages/BusinessDetailPage.tsx`: Change plan · Add sub-shop · Suspend in plain text, then one divider, then Clear data · Regenerate key · Delete in red | `SA:pages/BusinessDetailPage.tsx` | Different | A divider straight after the first item, and Suspend and Archive in red. | Billing, Suspend / Reactivate / Restore, Rebuild and Export data now sit in plain text. One divider leads to Archive and Delete permanently in red. | M | Fixed |
| 65 | Login footer | "CloudHouse Technologies" | "CloudHouse Technologies · Transport Superadmin Console" | Extra | Extra text under the card. | Same text as POS. | L | Fixed |
| 66 | Rebuild (all and per business) | kit `RebuildModal` runner | `SA:pages/business/ToolbarDialogs.tsx` `RebuildDialog` | Functional | Every rebuild stayed "Queued · Waiting its turn · 0%" and never ran in the dev console. React's StrictMode mounts twice, and the `closed` flag left true by the first unmount stopped the queue. | The flag is reset on every mount. A StrictMode regression test was added, which fails without the fix. Retested in the browser: "All 2 businesses rebuilt". | H | Fixed |
| 67 | Export & deletion › exports table | none (Transport-only) | `SA:pages/business/DangerTab.tsx` | Different | Seven columns in a 720px dialog: the Download button was cut off at the edge, with a sideways scrollbar. | "By" moved under the date. The table is now 660px in a 660px box. | M | Fixed |

### Found in the QA closure round (fourth round)

| # | Section | POS ref | Transport ref | Type | UI / Workflow / Functional difference | Correction | Prio | Status |
|---|---|---|---|---|---|---|---|---|
| 68 | After a permanent deletion | `POS:pages/BusinessDetailPage.tsx` `onDeleted={back}`: returns to the businesses list | `SA:pages/business/DangerTab.tsx`, `SA:pages/BusinessDetailPage.tsx` | Workflow | Transport stayed on the deleted business's page, which showed "Business not found · Try again" and reloaded it (a 404). | `DangerTab` takes `onDeleted`; the business page goes back to the list and refreshes only the list and the audit log. New test. Retested in the browser with a throwaway business: lands on the list, 0 errors. | M | Fixed |
| 69 | Top bar on phones | Same kit rule; POS's demo email (19 characters) just fits at 390px | `SA:styles.css` | Different | At 390px, Transport's 21-character admin email pushed Sign out 3px past the screen edge, and the page scrolled sideways. Any longer email does the same in POS. | Below 720px the email shortens with an ellipsis. Measured: page 390px wide at 390, Sign out ends at 374. The kit is untouched. | L | Fixed |
| 70 | Tab row and panels at 360px and below | Same kit; POS overflows too (page 376px at 360) | kit | Same | The fourth tab runs past the edge at 360px, and panels have a 320px minimum width. | Left as in POS: shared kit behaviour. Transport overflows less than POS (363px against 376px at 360). | L | N/A (parity) |

### Role correction: Staff is the only business role (fifth round, 2026-12-23)

The Transport business model has no business-level admin. Every account that works in a business is Staff; the console's
own accounts are the separate Super Admins. POS keeps a shop admin role, which is POS-specific and was not copied.
Decided by the owner on 2026-12-23: Staff may do everything in their business (as on the `feature/mobile-app` branch),
and the existing admin accounts are migrated to Staff. This supersedes the "Administrator" wording of rows 21, 24 and 34.

| # | Section | POS ref | Transport ref | Type | UI / Workflow / Functional difference | Correction | Prio | Status |
|---|---|---|---|---|---|---|---|---|
| 71 | Business roles and permissions | `POS:` shop admin + staff | `backend/auth/permissions.go`, migration `0035_staff_only_role.sql` | Functional | Transport had a business "admin" with all 23 permissions and Staff with 12 (no staff, settings, deletions, cancellations or finances). | One role, Staff (`mechanic`), with all 23 permissions; "admin" cannot sign in. Migration 0035 turned the 3 admin accounts into Staff, allows only Staff from then on, and ends open support sessions aimed at a former admin. Nothing deleted: row counts identical before and after. | H | Fixed |
| 72 | Staff tab, wizard, Overview, list, login-as | `POS:` Make admin, Administrator step, "n admin + n staff", admins first | `SA:pages/business/UsersTab.tsx`, `BusinessWizard.tsx`, `OverviewTab.tsx`, `BusinessesPage.tsx`, `support/LoginAsDialog.tsx` | Different | Role switch and Business Admin option, "Administrator" step, admin counts, admin chip. | Tab and panel "Staff", "+ Add staff" with no role choice, no Make admin/staff; wizard step "First staff"; Seats "n staff"; "First staff login"; login-as by name. The role-change endpoint is removed; adding a user with any role but Staff is refused (400). | H | Fixed |
| 73 | Mobile app staff screens | n/a | `src/features/staff/*`, `settings-screen.tsx`, `sign-in-screen.tsx` | Different | Admin pill, "The admin account cannot be edited/deactivated", Admin/Staff pill in Settings. | Everyone is listed and managed as Staff; only your own account is protected (no self-deactivate, self-reset or self-delete, enforced by the server). | M | Fixed |

### New Business modal cross-check (2026-12-24)

| # | Section | POS ref | Transport ref | Type | UI / Workflow / Functional difference | Correction | Prio | Status |
|---|---|---|---|---|---|---|---|---|
| 74 | Wizard Branding step | `POS:components/BusinessWizard.tsx` + kit `BrandingStep`, `pos/branding.ts` | `SA:pages/business/BusinessWizard.tsx`, `SA:brand/branding.ts`, `backend/controllers/platform_brand.go` | Missing | Transport had only an invoice logo picker; POS has the full brand editor (Logo, Colours, Header, Typography, live preview). | The same kit `BrandingStep`, edge to edge. The brand is saved on the business (migration 0036) and used by the app (logo in the top bar, accent colour) and on invoices (letterhead, colours, font, size). | H | Fixed |
| 75 | Wizard step 1 Short name / subtitle | `POS:` Short name, Sidebar subtitle | `SA:pages/business/BusinessWizard.tsx` | Missing | Not asked. | "Short name (optional)" and "Subtitle (optional)" in POS's place. | M | Fixed |
| 76 | Wizard step bar | kit `.sa-steps` | `SA:styles.css` | Different | My override stretched the steps. | Override removed; the steps render as in POS. | L | Fixed |
| 77 | Overview Brand colours / Short name | `POS:pages/BusinessDetailPage.tsx` | `SA:pages/business/OverviewTab.tsx` | Different | A "Logo" row and a separate Logo dialog; no Short name row. | "Brand colours" with the kit's chips and Change, which opens the Branding step; "Short name" row. | M | Fixed |
| 78 | Required-field marker | `POS:` no marker on any label | `SA:ui/Form.tsx` | Different | Transport showed a red "*" after required labels. | Removed; inputs stay `required` and missing values are named under the field. | L | Fixed |
| 79 | Wizard Review step | `POS:` note at the top, "Reason (optional)", first desktop build | `SA:pages/business/BusinessWizard.tsx`, `SA:api/client.ts`, `backend/controllers/platform_audit.go` | Missing | No note and no reason. | POS's note (in Transport's words for create) and the kit's `ReasonField`; the reason is recorded on every audit row of the save. The desktop build option is POS-only (see #13). | M | Fixed |


## Totals

| Measure | Count |
|---|---|
| Sections audited | 22 |
| Differences listed | 79 (rows 19, 28, 43, 61, 62, 63 and 70 confirm identical behaviour; #57 reverted to POS's layout) |
| Missing POS features found | 17 (#3, 4, 8, 11, 12, 14, 18, 22, 24, 25, 27, 54, 74, 75, 79, plus the original DevTools PIN and Rebuild all buttons) |
| Unnecessary or extra additions found | 14 (#2, 7, 9, 10, 15, 17, 20, 32, 36, 37, 38, 39, 52, 55) |
| Workflow differences | 7 (#13, 16, 24, 36, 39, 40, 68); #22, 23 and 41 removed with plans |
| Functional, visual or behaviour differences | 30 (the remaining "Different" rows, including #56–60 found in the browser) |
| Corrections made | 47 rows marked Fixed (including earlier rounds: #12, 13, 39, 44, 46; alignment round: #56, 58–60; QA round: #64–67; closure round: #68, 69; role correction: #71–73; New Business modal: #74–79) |
| Kept for Transport's needs or for parity | 22 (N/A rows, including #57 after the revert and #70) |
| Still pending | 3 (#24, 40, 53); #23 and #41 closed by the removal of plans |

## Pending items

These are **still open** (#23 and #41 were closed on 2026-12-24 when plans were removed). Each needs your decision; none was closed without one. The closure round re-checked each against both code bases.

### #40 Delete flow (priority H)
- **What it means.** POS deletes a business in one step: type its code and a reason, and it is gone at once. Transport needs five steps:
  1. Archive the business.
  2. Make an export and download it (within the last 24 hours).
  3. Schedule the deletion (code, reason and your password).
  4. Wait 30 days. The deletion can be cancelled at any time.
  5. Confirm (code and password).
- **Evidence.** In this round the whole Transport flow ran end to end on throwaway businesses. Three layers enforce the wait: the disabled button, the server's 409 ("can be confirmed from 22 Jan 2027"), and a database check constraint (`chk_business_deletions_wait`).
- **Impact.**
  - Keeping it: the flow differs from POS and takes 30 days.
  - Changing it: invoices and payments are financial records, so a one-step delete has no undo and no export safeguard. It would also mean dropping the database constraint and changing server code, which is a migration.
- **Recommendation.** Keep Transport's flow. The wording and dialogs already follow POS's style. Choose POS's one-step delete only if instant deletion is a business requirement.

### #53 Accent colour (priority M)
- **What it means.** The kit's accent is violet (hue 284). POS overrides it with its own pink brand (hue 346).
- **Evidence.** In this round every hover, pressed and focus state was measured in both consoles: primary and secondary buttons, nav items, tabs, menu items, table rows and the search field. Lightness changes, the 3px focus ring and the press behaviour are identical. **The hue is the only difference.**
- **Impact.** Purely visual. The change is one CSS variable (`--sa-brand` and its shades) in `styles.css`, with no logic involved.
- **Recommendation.** Use Transport's own brand accent `#2A4FE0` (from `design/DESIGN_SPEC.md`), so the console matches the mobile app. Copying POS's pink would make Transport look like POS. Waiting on your choice of violet, pink or `#2A4FE0`.

### #24 Owner login step when editing (priority M)
- **What it means.** POS's Edit details wizard has an "Owner login" step for changing the owner's email. Transport's edit wizard has no such step: Overview's "First staff login → Change" opens the Staff tab.
- **Evidence.** The Staff tab can add staff, activate or deactivate them, and reset passwords (roles no longer exist, see #71). **No server endpoint can change a user's email** (checked in `backend/routers/platform.go`).
- **Impact.** Adding the step needs a new endpoint (with checks for duplicate emails, ending the user's sessions and an audit entry), plus the wizard step and tests.
- **Recommendation.** Add it if owners' emails need correcting in practice. The workaround today is to add the new person as staff and deactivate the old account, which works but is clumsy.

## Files changed in this audit round

Server:
- `backend/controllers/platform_business.go`: list rows gain `admin_count` and the subscription's price, currency and cycle.

Console:
- `superadmin-web/src/api/types.ts`
- `superadmin-web/src/layout/Shell.tsx`
- `superadmin-web/src/pages/BusinessesPage.tsx`
- `superadmin-web/src/pages/BusinessDetailPage.tsx`
- `superadmin-web/src/pages/business/OverviewTab.tsx`
- `superadmin-web/src/pages/ActivityPage.tsx`
- `superadmin-web/src/pages/business/BusinessWizard.tsx`
- `superadmin-web/src/ui/Feedback.tsx`
- `superadmin-web/src/ui/Dialogs.tsx`
- `superadmin-web/src/styles.css`
- `superadmin-web/src/test/screens.test.tsx`

Alignment round (second crosscheck):
- `superadmin-web/src/styles.css`: alignment block at the end (#56–60).
- `superadmin-web/src/pages/business/OverviewTab.tsx`: `sa-kv-full` on Invoice & tax (#58).

QA closure round:
- `superadmin-web/src/pages/business/DangerTab.tsx` and `superadmin-web/src/pages/BusinessDetailPage.tsx`: back to the list after a confirmed deletion (#68).
- `superadmin-web/src/styles.css`: phone top bar email (#69).
- `superadmin-web/src/test/screens.test.tsx`: test for #68.

Earlier in the same session: DevTools PIN, Rebuild, Login as and migration 0034 (see the final report).
