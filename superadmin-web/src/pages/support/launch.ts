import type { AppType } from "../../api/types"

const clean = (value: string | undefined) => (value ?? "").trim().replace(/\/+$/, "")

/** Where the CloudHouse Transport app runs in a browser (its Expo web build); a mobile business's "Login as" opens it in
 * its own window. Development: Expo's default web port. */
export const APP_PREVIEW_URL = clean((import.meta.env.VITE_APP_PREVIEW_URL as string | undefined) ?? (import.meta.env.DEV ? "http://localhost:8081" : ""))

/** Where a website business works; its "Login as" opens it in a new tab, already signed in. */
export const BUSINESS_WEB_URL = clean((import.meta.env.VITE_BUSINESS_WEB_URL as string | undefined) ?? (import.meta.env.DEV ? "http://localhost:5174" : ""))

/** Where "Login as" goes for a business of this type. Empty: not set up, so the console gives the one-time code instead. */
export function launchBase(appType: AppType | undefined): string {
	return appType === "web" ? BUSINESS_WEB_URL : APP_PREVIEW_URL
}

/** The address that signs in. The one-time code travels in the fragment, so it is never sent to a server or written to
 * its logs; the app or website reads it, signs in with it (once) and clears it from the address. */
export function launchSrc(base: string, code: string, appType?: AppType): string {
	// the website has a page for it (/support-login); the app reads the code from its start address
	const path = appType === "web" ? "/support-login" : "/"
	return `${base.replace(/\/+$/, "")}${path}#support_code=${encodeURIComponent(code)}`
}

/** A window just big enough for the phone, at the right edge of the screen beside the console; the website opens as a normal tab. */
export function windowFeatures(appType: AppType | undefined): string | undefined {
	if (appType === "web") return undefined
	const width = 470
	const height = Math.min(960, Math.max(640, window.screen.availHeight - 40))
	const left = Math.max(0, window.screen.availWidth - width - 8)
	return `popup=yes,width=${width},height=${height},left=${left},top=10,resizable=yes,scrollbars=no`
}

/** Calls onClosed once the window has been closed. It runs outside any page component, so it keeps watching after the
 * "Login as" dialog is gone. */
export function watchClosed(win: Window, onClosed: () => void): void {
	const timer = setInterval(() => {
		if (!win.closed) return
		clearInterval(timer)
		onClosed()
	}, 1000)
}

/** Whether something answers at that address; a refused connection (nothing running there) rejects the request. */
export async function reachable(url: string): Promise<boolean> {
	const abort = new AbortController()
	const timer = setTimeout(() => abort.abort(), 3000)
	try {
		await fetch(url, { mode: "no-cors", signal: abort.signal })
		return true
	} catch {
		return false
	} finally {
		clearTimeout(timer)
	}
}
