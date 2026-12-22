/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from "vite"
import react from "@vitejs/plugin-react"

// In development the console calls the backend through this proxy, so no CORS setting is needed locally.
// In production set VITE_API_URL to the backend address (and ADMIN_WEB_URL in the backend .env to this site).
/**
 * The console may only talk to itself and to the API (Content-Security-Policy connect-src). The API's origin comes
 * from VITE_API_URL at build time; without it (development, behind the proxy) only the console's own origin is allowed.
 */
export function apiOrigin(apiUrl: string | undefined): string {
	const value = (apiUrl ?? "").trim()
	if (value === "") return ""
	const url = new URL(value)
	if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(`VITE_API_URL must be an http(s) address, not ${value}`)
	return url.origin
}

function contentSecurityPolicy(apiUrl: string | undefined): Plugin {
	const origin = apiOrigin(apiUrl)
	return {
		name: "content-security-policy",
		transformIndexHtml: (html) => html.replace("%API_ORIGIN%", origin).replace("'self' ;", "'self';"),
	}
}

export default defineConfig(({ mode }) => {
	const env = loadEnv(mode, process.cwd(), "")
	return {
		plugins: [react(), contentSecurityPolicy(env.VITE_API_URL)],
		server: {
			port: 5173,
			proxy: { "/api": { target: env.VITE_PROXY_TARGET || "http://localhost:8095", changeOrigin: true } },
		},
		build: { sourcemap: false },
		test: { environment: "jsdom", globals: true, setupFiles: ["./src/test/setup.ts"], css: false },
	}
})
