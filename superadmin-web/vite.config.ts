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

/** The one other origin the console may frame: the app's web build, shown in the "Login as" phone preview. */
export function previewOrigin(previewUrl: string | undefined): string {
	const value = (previewUrl ?? "").trim()
	if (value === "") return ""
	const url = new URL(value)
	if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(`VITE_APP_PREVIEW_URL must be an http(s) address, not ${value}`)
	return url.origin
}

function contentSecurityPolicy(apiUrl: string | undefined, previewUrl: string | undefined, webUrl: string | undefined): Plugin {
	const origin = apiOrigin(apiUrl)
	const frames = [previewOrigin(previewUrl), previewOrigin(webUrl)].filter(Boolean).join(" ")
	return {
		name: "content-security-policy",
		transformIndexHtml: (html) => html.replace("%API_ORIGIN%", origin).replace(/%PREVIEW_ORIGIN%/g, frames).replace(/'self'\s+;/g, "'self';").replace(/(https?:\/\/\S+)\s+;/g, "$1;"),
	}
}

export default defineConfig(({ mode }) => {
	const env = loadEnv(mode, process.cwd(), "")
	return {
		// development: the app's web build runs on Expo's default web port unless VITE_APP_PREVIEW_URL says otherwise
		plugins: [react(), contentSecurityPolicy(env.VITE_API_URL, env.VITE_APP_PREVIEW_URL ?? (mode === "development" ? "http://localhost:8081" : ""), env.VITE_BUSINESS_WEB_URL ?? (mode === "development" ? "http://localhost:5174" : ""))],
		server: {
			port: 5173,
			proxy: { "/api": { target: env.VITE_PROXY_TARGET || "http://localhost:8095", changeOrigin: true } },
		},
		build: { sourcemap: false },
		test: { environment: "jsdom", globals: true, setupFiles: ["./src/test/setup.ts"], css: false },
	}
})
