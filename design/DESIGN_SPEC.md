# Cloudhouse Transport: Mobile UI Design Spec

Approved visual direction for the mobile app (React Native + Expo). It complements `MOBILE_IMPLEMENTATION_PLAN.md`. Where this file and section 12 of the plan differ on visual style, **this file wins** (the plan's black-and-white style is replaced by the look below).

Reference source: the HTML screens in `design/project/*.dc.html`. Open them in a browser for layout and spacing. They are mockups with sample data only, not app code. Do not copy the HTML; rebuild each screen natively using the tokens below.

## Tokens

| Token | Value | Use |
|---|---|---|
| ink | `#0B1220` | Text, hero cards, active chips |
| accent | `#2A4FE0` | Primary buttons, active tab, links |
| accentSoft | `#E8EEFF` | Active tab pill, selected mode chip, avatar chips |
| accentLight | `#8FA8FF` | Progress fill on dark cards |
| chartBilled | `#6F8CF0` | "Billed" bars (Received uses accent) |
| ground | `#F3F5F9` | Screen background |
| card | `#FFFFFF` | Cards, sheets, tab bar |
| line | `#E4E8F0` | Card borders, dividers |
| inputLine | `#D5DBE6` | Input borders, outlined buttons |
| inputBg | `#F7F8FB` | Input background |
| textMuted | `#5B6577` | Secondary text |
| textLabel | `#2E3748` | Field labels |
| onInkMuted | `#AEB8CF` | Secondary text on dark cards |

**Status pills** (always show the word, never colour alone):

| Status | Text | Background |
|---|---|---|
| Overdue | `#B3261E` | `#FDE7E5` |
| Partially paid | `#8A5200` | `#FFF0D1` |
| Paid | `#0B6B43` | `#E2F4EA` |
| Unpaid / Cancelled / Closed | `#3B4A66` | `#E8ECF4` |

**Type:** Space Grotesk (500/600/700) for titles and amounts. Inter (400/500/600/700) for everything else.
Sizes: screen title 26, amount hero 36, card amount 20 to 32, body 14, label 13, caption 12, tab label 11.

**Shape and spacing:** screen padding 20. Card radius 20 (hero cards 24, sheets 28 top corners, inputs 14, buttons 16, pills 999). Gap between cards 10 to 12. Touch targets at least 44, primary buttons 56. Bottom tab bar 84 including safe area.

## Screens and navigation

Flow: Sign in → Dashboard → Invoices → Invoice detail → Record payment. Bottom tabs: Dashboard, Customers, Invoices, Expenses, Settings (active tab = accent icon and label on an accentSoft pill).

| Screen | File | Key elements |
|---|---|---|
| Sign in | `Main.dc.html` | Dark header with logo and tagline; white form sheet; email, password with show/hide; Sign in; "ask a colleague to reset" text |
| Dashboard | `Dashboard.dc.html` | Dark "Total received" hero with progress; Outstanding and Overdue tiles; Billed vs received bars (tap a month for exact values); recent invoices |
| Invoices | `Invoices.dc.html` | Search; scrolling status chips (All, Unpaid, Partially paid, Overdue, Paid, Cancelled, Closed); invoice cards; "+" new invoice |
| Invoice detail | `InvoiceDetail.dc.html` | Status, total, paid/balance bar; customer and vehicle; items; subtotal, VAT, deduction, total; bottom bar Share, Document, Record payment |
| Record payment | `RecordPayment.dc.html` | Bottom sheet; Full/Partial switch; amount (locked in Full); balance left; mode chips; bank and date; Close invoice switch (Partial only) |
| Expenses | `Expenses.dc.html` | Period total with Today, This week, Top category; search and filter; period chips; expense cards with category icon and file count |
| Tab bar | `TabBar.dc.html` | Shared bottom navigation |

## Rules

- All business rules, validations and permissions stay as in `MOBILE_IMPLEMENTATION_PLAN.md`. The mockups show layout only. Their figures are sample data.
- Do not draw the dashboard or any screen from the mockup data. Use real API data.
- Screens not yet designed (Customers, New invoice form, Item editor, Settings, Staff, Categories, Document preview) must reuse the same tokens, cards, sheets and chips.
- Light theme only in version 1.
