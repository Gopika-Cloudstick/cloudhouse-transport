# Cloudhouse Transport

Android and iOS app for Cloudhouse Transport, with its own backend in [`backend/`](backend/) (Go + PostgreSQL) and its own database. The backend started as a copy of the Billing App's backend, so the API, accounts and permissions work the same way, but it shares no data with the Billing App.

- What it does and why: [MOBILE_IMPLEMENTATION_PLAN.md](MOBILE_IMPLEMENTATION_PLAN.md)
- Look and layout: [design/DESIGN_SPEC.md](design/DESIGN_SPEC.md)
- Differences from the web app: [src/core/PARITY.md](src/core/PARITY.md)

## Run it

You need Node.js 22 or newer and Android Studio (or a Mac with Xcode for iOS). To open it in Expo Go, run `npm start` (it runs `expo start --go`) and scan the QR code; for a development build use `npm run dev-client`. In Expo Go sharing then always opens the phone's share menu, and nothing is kept for offline reading.

1. `npm ci`
2. Copy `.env.example` to `.env.local` and set `EXPO_PUBLIC_API_URL`. Set up the backend: create a Postgres database (e.g. `cloudhouse_transport`), copy `backend/.env.example` to `backend/.env` and fill it in, then run `go run .` in `backend/` (port 8095). The first start creates the tables and the admin account from `ADMIN_EMAIL` / `ADMIN_PASSWORD`; then fill in the company details on the Settings page, as they are printed on every invoice. For sample data, use a database whose name ends in `_test` and run `backend/seed/test_data.sql` with psql after the first start.
3. `npx expo run:android` builds and opens the app. Later, `npx expo start --dev-client` is enough.

To test on a phone that is not on the same Wi-Fi, start the backend and run `npm run phone`. It starts (or reuses) a Cloudflare quick tunnel to the backend, reads its address and starts Expo Go with it, so the address is never typed by hand. It needs `cloudflared` installed.

To test on a phone over Wi-Fi, start the backend with `powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1` instead of `go run .`. `go run` builds a new program file each time; Windows Firewall silently blocks each new one, and the app then says "Cannot reach the server". The script builds the backend to one fixed path (`%LOCALAPPDATA%\cloudhouse-dev\cloudhouse-backend.exe`), which needs a single inbound firewall Allow rule on Private networks; the script prints the command to add it if it is missing. The laptop's network must also be set to Private.

On Windows, the path to the project and to the Android SDK must be short and without spaces, otherwise the native build fails. `subst X: "<parent folder>"` gives a short path: build from `X:\cloudhouse-transport`. Do not map the project folder itself to the drive; Expo cannot find a project at the root of a drive.

## Check it

`npm run check` runs the type check, lint and tests. CI runs the same.

Backend: `go test ./...` in `backend/`. The API tests in `backend/routers/` run only with a separate, empty test database: see the top of `backend/routers/integration_test.go`.

The tests compare the app with recorded answers of the web app (`test/fixtures/web-cases.json`) and with amounts saved by the real server (`test/fixtures/server-money.json`). When the web app's calculations change, record them again with the scripts in `scripts/`.

## Release it

Builds use [EAS](https://docs.expo.dev/build/introduction/): `eas build --profile preview` for testers, `--profile production` for the stores. Both stop unless `EXPO_PUBLIC_API_URL` is an `https://` address; set it as an EAS environment variable.

Before the first store upload, confirm the app ID in `app.config.ts`. It cannot be changed afterwards.

## Where things are

| Folder | Contents |
|---|---|
| `app/` | Routes only |
| `src/core/` | Types, API services, rules and calculations, without any UI |
| `src/features/` | Screens, by subject |
| `src/ui/`, `src/theme/` | Shared components and design values |
| `src/hooks/`, `src/store/`, `src/storage/` | Data loading, session state, encrypted storage |
