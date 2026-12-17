# Cloudhouse Transport

Android and iOS app for the Billing App. It uses the same backend, accounts and permissions as the web app.

- What it does and why: [MOBILE_IMPLEMENTATION_PLAN.md](MOBILE_IMPLEMENTATION_PLAN.md)
- Look and layout: [design/DESIGN_SPEC.md](design/DESIGN_SPEC.md)
- Differences from the web app: [src/core/PARITY.md](src/core/PARITY.md)

## Run it

You need Node.js 22 or newer and Android Studio (or a Mac with Xcode for iOS). To open it in Expo Go, run `npm start` (it runs `expo start --go`) and scan the QR code; for a development build use `npm run dev-client`. In Expo Go sharing then always opens the phone's share menu, and nothing is kept for offline reading.

1. `npm ci`
2. Copy `.env.example` to `.env.local` and set `EXPO_PUBLIC_API_URL`. Start the backend: copy `backend/.env.example` to `backend/.env`, fill it in, create the Postgres database, then run `go run .` in `backend/` (port 8095).
3. `npx expo run:android` builds and opens the app. Later, `npx expo start --dev-client` is enough.

On Windows, the path to the project and to the Android SDK must be short and without spaces, otherwise the native build fails. `subst X: "<parent folder>"` gives a short path: build from `X:\cloudhouse-transport`. Do not map the project folder itself to the drive; Expo cannot find a project at the root of a drive.

## Check it

`npm run check` runs the type check, lint and tests. CI runs the same.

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
