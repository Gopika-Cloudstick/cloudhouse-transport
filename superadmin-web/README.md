# CloudHouse Transport – Platform console

The web console for platform administrators (Super Admin). It creates and manages transport businesses:
provisioning, suspend / reactivate / archive / restore, business users, settings and invoice branding,
currency and time zone, modules, and the platform audit log.

It talks only to the backend's `/api/v1/platform` API, with a platform token (`aud=platform`). Business
tokens from the mobile app are refused there, and platform tokens are refused by the app's API.

## Run it

```sh
cd superadmin-web
npm install
cp .env.example .env.local   # optional; the defaults suit local development
npm run dev                  # http://localhost:5173
```

The backend must be running (`cd backend && go run .`). In development the Vite proxy forwards `/api` to
`VITE_PROXY_TARGET` (default `http://localhost:8095`, the backend's `PORT`).

The first platform admin is created by the backend at start from `PLATFORM_ADMIN_NAME`,
`PLATFORM_ADMIN_EMAIL` and `PLATFORM_ADMIN_PASSWORD` in `backend/.env` (password: 12 characters or more).
Change the password under **Account** after the first sign-in.

## Build and deploy

```sh
VITE_API_URL=https://api.example.com npm run build   # output in dist/
```

Serve `dist/` over HTTPS, as a single-page app (unknown paths fall back to `index.html`). Add the
console's origin to the backend's `ADMIN_WEB_URL` (comma-separated list), so CORS allows it.
If neither `FRONTEND_URL` nor `ADMIN_WEB_URL` is set, the backend allows only local development pages
(`localhost`) and logs a warning; it never allows every origin. Set them in production.

The Content-Security-Policy in `index.html` lets the console connect only to itself and to the origin of
`VITE_API_URL`, filled in at build time. Set the same policy (plus `frame-ancestors 'none'`, which browsers ignore
in a `<meta>` tag) as HTTP headers on the web server, together with `Strict-Transport-Security`.

Exports of business data are downloaded through the API with the console's sign-in; the console never receives a
link that works without it. The backend's `EXPORT_DIR` must be private storage outside any web root.

The billing screens (the Billing window: subscription, charges and payments) appear only when the backend runs with `SAAS_BILLING_ENABLED=true`.

## Checks

```sh
npm run check   # type check, tests (Vitest + Testing Library), production build
```

## Session

The token is kept in `sessionStorage`. It ends when the tab closes, after 8 hours, or when the admin's
password changes or they are deactivated. Every request is re-checked against the database.
