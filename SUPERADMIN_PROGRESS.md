# Super Admin – progress (Phases 4–6)

Working notes for the Phase 4–6 run on `feature/superadmin`. Nothing is committed; Phases 1–3 are staged by the user.

## Status
| Phase | State |
|---|---|
| 4 Login-as | Done: backend, console, mobile, tests |
| 5 Export & permanent deletion | Done: migration 0031, backend, console, tests |
| 6 Optional SaaS billing | Done: migration 0032 behind SAAS_BILLING_ENABLED, backend, console, app reminder, tests |
| Production review, final regression, report | Done |

## Phase 4 – done
- Migration `0030_impersonation_sessions.sql` applied to `cloudhouse_test` (backup `cloudhouse_test_pre_phase4.dump` in the session scratchpad); rehearsal on `cloudhouse_rehearsal_test` up/down/up passed.
- Backend: `auth/impersonation.go`, `controllers/platform_impersonation.go`, `controllers/support_session.go`, `controllers/maintenance.go`, `routers/support_test.go`; edits in `auth/auth.go`, `controllers/login.go`, `platform_business.go`, `platform_auth.go`, `routers/login.go`, `routers/platform.go`, `routers/route.go`, `main.go`.
- Console: `src/pages/support/*`, banner in `Shell.tsx`, Support tab, `/support` page.
- Mobile: support sign-in on the sign-in screen, `features/auth/support-banner.tsx` (in `app/(app)/_layout.tsx`), Settings → Support access.
- Tests run: Go integration 23/23 on `cloudhouse_test`; `go test ./controllers/ ./auth/` pass; superadmin-web 28/28 + build; mobile `npm run check` 113/113.
- Fixed during tests: support-session refusals did not stop the handler (`forbidden()` returns nil) – now `(failure, ok)`.

## Phase 5 – done
- `0031_business_exports_deletions.sql` (backup `cloudhouse_test_pre_phase5.dump`); `controllers/platform_export.go`, `controllers/platform_deletion.go`, `models/export.go`, `routers/purge_test.go`; console `pages/business/DangerTab.tsx`.
## Phase 6 – done
- `0032_saas_billing.sql` (backup `cloudhouse_test_pre_phase6.dump`); `auth/billing.go`, `controllers/platform_billing.go`, `models/billing.go`, `routers/billing_test.go`; console `pages/billing/*`; app past-due banner.
- Go integration 29/29 (two runs); rehearsal 11 migrations to 0032 pass; console 40/40; mobile 115/115.

## Production review – done
- CORS never `*` (`common/origins.go`), `TRUSTED_PROXIES` for the client address (`common/proxies.go`), global and logo body limits (`routers/route.go`), console CSP `connect-src` from `VITE_API_URL` (`superadmin-web/vite.config.ts`).
- Plan document: section 16 (implementation notes, runbook additions).

## Final regression (2026-12-22)
- Go: build, vet, gofmt clean; unit tests pass; integration 31/31 on `cloudhouse_test`; rehearsal 11 migrations up/down/up on `cloudhouse_rehearsal_test`.
- superadmin-web: tsc, Vitest 41/41, build. Mobile: tsc, eslint (2 existing warnings), Jest 115/115.
- Dev database `cloudhouse_transport_test`: read-only fingerprint unchanged (21 migrations).

## Next steps
None in this run. Phase 7 (hardening and release) was not started.
