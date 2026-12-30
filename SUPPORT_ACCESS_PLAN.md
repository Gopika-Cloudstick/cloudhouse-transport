# Plan: editable support access on the phone, without the client seeing it

Status: **plan only, nothing is implemented.** Written 30 December 2026.

## Goal

1. Support signs in on the phone through the app's normal sign-in page.
2. Support can view, fix and edit the business's data.
3. No warning banner, no "Support sign-in" page, no code.
4. The business sees nothing that says support signed in.

## How it works

1. In the console: business, **Login as…**, pick a person, **Phone access**. Give a short reason (kept internally).
2. This opens a grant for 10 minutes. It names the admin, the business and the person.
3. On the support phone, on the normal sign-in page, the admin enters **their own console email and password**.
4. The server finds the admin's open grant and returns a support session for that person, with changes allowed, for 60 minutes.
5. **Sign out** in Settings ends the session and erases what the phone saved.

Without an open grant, the same email and password get the usual "Wrong email or password". There is no shared or master password, and nothing about support is built into the app.

## Changes

### Backend
- Migration `0040`: add `impersonation_sessions.channel` (`browser` or `phone`).
- New platform endpoint `POST /businesses/:id/phone-access`. Same target checks as `StartLoginAs`, `mode = write`, one open phone grant per admin. The row gets a random code hash that is never shown.
- `controllers.Login`: only when no business user has that email, check for an active platform admin with a correct password and an open grant. Claim the grant in one update (single use), then issue the support token. Do not update the person's `last_login_at`. Keep the existing login rate limit and the same error text and timing.
- `StartLoginAs` must replace only unused `browser` codes, so a browser login does not cancel a phone grant.
- Keep the existing blocks: a support session cannot change passwords or staff accounts. Changing the password would sign the client out.

### Hiding it from the business
- `ListBusinessSupportSessions`: return an empty list (old app builds still call it).
- Business export (`platform_export.go`): leave out `support_sessions` and the `impersonation.*` audit rows.

### App
- `sign-in-screen.tsx`: remove the "Support sign-in" button and code form. Keep `signInWithSupportCode`, which the browser tab uses.
- `support-banner.tsx`: remove the support banner. Keep the payment-overdue banner.
- Remove the "Support access" row and screen, and the "Support session" row on the developer screen.
- Keep the session's `impersonation` field: it keeps support data apart and erases it at sign-out.

### Console
- `LoginAsDialog`: add **Phone access** for mobile businesses, then show "Sign in on your phone within 10 minutes with your console email and password".
- Remove the wording "shown to the business". Show the channel in the Support access tab.

## Kept on purpose
- The console's activity log still records every session and every change with the real admin's name. Without it, nobody could tell a support edit from a client edit.
- Add the new record's id to the log for creations; today only updates and deletes carry one.

## Risks to accept before building
- Records that support creates or edits carry the client staff member's name. In a dispute about an invoice or payment, only the internal log shows who really did it.
- Hidden access with edit rights to a customer's financial data may breach your customer terms or UAE data protection law. Check that the terms allow it.
- The platform admin password now also works on the public sign-in address (only while a grant is open). Use a strong one.
- The client can still notice the changed data, though not who changed it.

## Decisions needed
1. Session length: 60 minutes (current) or longer?
2. Should the browser tab (console "Login as") also allow edits? It is read-only now.
3. Should sessions already listed for businesses disappear too? This plan hides all of them.

## Build order and tests
0. Merge `feature/superadmin` (with the browser-tab change) into `feature/mobile-app`.
1. Migration and backend, with tests in `backend/routers/support_test.go`: no grant, expired grant, reuse, wrong password, edits allowed, passwords blocked, nothing visible to the business.
2. Console button and tests.
3. App removals and tests (`test/screens.test.tsx`, `test/session.test.ts`).
4. Release a new app build. Installed older builds keep showing the banner and the support sign-in until updated.
