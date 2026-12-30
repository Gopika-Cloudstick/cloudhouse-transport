import { Platform } from "react-native"
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister"
import { persistQueryClient } from "@tanstack/react-query-persist-client"

import { tokenHolder, tokenLifetime } from "@/core/http/token"
import { resetLocale, setLocale } from "@/core/locale"
import { authService } from "@/core/services/authService"
import type { AuthUser, LoginPayload } from "@/core/types/auth-types"
import { CACHE_LIFETIME, queryClient } from "@/hooks/query-client"
import { clearCache, isFirstLaunch, openCache } from "@/storage/cache-storage"
import { clearTemporaryFiles } from "@/storage/files"
import { sessionStorage } from "@/storage/session-storage"
import { sessionExpired, signedIn, signedOut, userUpdated } from "@/store/auth-slice"
import { store } from "@/store/store"

let expiresAt = 0
let expiryTimer: ReturnType<typeof setTimeout> | undefined
let stopSaving: (() => void) | undefined

/** Milliseconds until the session ends; 0 or less when it has ended. */
export function sessionTimeLeft(): number {
	return expiresAt - Date.now()
}

function expire(): void {
	if (tokenHolder.get() === null) return
	// a support session that ended is not continued by signing in again: everything it saw is erased
	if (store.getState().auth.user?.impersonation) {
		void signOut()
		return
	}
	tokenHolder.set(null)
	clearTimeout(expiryTimer)
	void sessionStorage.clear()
	store.dispatch(sessionExpired())
}

/** Ends the session when its time is up, also when the phone slept through the timer. */
export function checkExpiry(): void {
	clearTimeout(expiryTimer)
	if (tokenHolder.get() === null) return
	const left = sessionTimeLeft()
	if (left <= 0) return expire()
	expiryTimer = setTimeout(checkExpiry, Math.min(left + 500, 30 * 60 * 1000))
}

/**
 * Whether two users are the same account in the same business. The id alone is not enough: another server (or a new
 * database) numbers its users from 1 again, and its user 1 must not see what the old user 1 left on this phone.
 */
function sameAccount(a: AuthUser | null | undefined, b: AuthUser): boolean {
	return (
		!!a &&
		a.id === b.id &&
		a.email.trim().toLowerCase() === b.email.trim().toLowerCase() &&
		(a.business?.id ?? 0) === (b.business?.id ?? 0) &&
		!a.impersonation &&
		!b.impersonation
	)
}

/** The key the saved data is kept under: data of another account, business or format is never shown. */
export function cacheBuster(account: AuthUser): string {
	const support = account.impersonation ? ":support:" + account.impersonation.id : ""
	return "v3:" + (account.business?.id ?? 0) + ":" + account.id + ":" + account.email.trim().toLowerCase() + support
}

async function saveDataFor(account: AuthUser): Promise<void> {
	stopSaving?.()
	stopSaving = undefined
	try {
		const cache = await openCache()
		// a save is throttled: one already scheduled when saving stops would write this account's data back after the
		// wipe, so writes end with it
		let saving = true
		const persister = createSyncStoragePersister({
			storage: {
				getItem: (key) => cache.getString(key) ?? null,
				setItem: (key, value) => {
					if (saving) cache.set(key, value)
				},
				removeItem: (key) => void cache.remove(key),
			},
			key: "queries",
			throttleTime: 2000,
		})
		// data saved for another account (see sameAccount), or by another version of this format, is thrown away
		const buster = cacheBuster(account)
		const [stop, restored] = persistQueryClient({ queryClient, persister, maxAge: CACHE_LIFETIME, buster })
		stopSaving = () => {
			saving = false
			stop()
		}
		await restored
	} catch {
		// without the saved copy the app still works; it only has nothing to show while offline
	}
}

async function wipe(): Promise<void> {
	stopSaving?.()
	stopSaving = undefined
	clearTimeout(expiryTimer)
	tokenHolder.set(null)
	expiresAt = 0
	queryClient.clear()
	await clearCache()
	clearTemporaryFiles()
	resetLocale()
	await sessionStorage.clear()
}

/**
 * In a browser, the console's "Login as" opens the app at an address like /#support_code=ABCD2345. The code is read once and
 * removed from the address at once (it works only once, and must not stay in the history). Always null on a phone.
 */
function takeSupportCodeFromAddress(): string | null {
	if (Platform.OS !== "web" || typeof window === "undefined") return null
	const code = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("support_code")
	if (code === null) return null
	window.history.replaceState(null, "", window.location.pathname + window.location.search)
	return code.trim() || null
}

let starting: Promise<void> | null = null

/** Runs once when the app opens: signs in with a support code from the address (web), or continues the saved session. */
export function startSession(): Promise<void> {
	// two calls at once (a development double-run) share one start, so the one-time code is only used once
	starting ??= begin().finally(() => {
		starting = null
	})
	return starting
}

async function begin(): Promise<void> {
	tokenHolder.setUnauthorizedHandler(expire)
	// marked before anything else: marked only later, a new browser's first reload would sign a code session out
	const firstLaunch = isFirstLaunch()
	const code = takeSupportCodeFromAddress()
	if (code) {
		try {
			await signInWithSupportCode(code)
			return
		} catch {
			// a spent or expired code: the normal sign-in screen follows
			await sessionStorage.clear()
		}
	}
	if (firstLaunch) await sessionStorage.clear()
	const saved = await sessionStorage.read()
	if (!saved || saved.expiresAt <= Date.now()) {
		await wipe()
		store.dispatch(signedOut())
		return
	}
	tokenHolder.set(saved.token)
	expiresAt = saved.expiresAt
	setLocale(saved.user.business)
	await saveDataFor(saved.user)
	store.dispatch(signedIn(saved.user))
	checkExpiry()
	void refreshSession()
}

/** Re-reads the signed-in user, so permission changes apply without signing in again. A failure keeps the session. */
export async function refreshSession(): Promise<void> {
	const { user, locked } = store.getState().auth
	if (!user || locked) return
	try {
		const fresh = await authService.session(user.id)
		const token = tokenHolder.get()
		const current = store.getState().auth.user
		if (!token || !current || fresh.id !== current.id) return
		// the user was moved to another business: what is saved on the phone belongs to the old one
		if (current.business && fresh.business && current.business.id !== fresh.business.id) {
			await signOut()
			return
		}
		setLocale(fresh.business)
		store.dispatch(userUpdated(fresh))
		await sessionStorage.write({ token, user: fresh, expiresAt })
	} catch {
		// offline, or refused: a refused token is already handled by the network client
	}
}

/**
 * Signs in. After an expired session the same user continues where they were, with any open form intact; a different
 * user starts clean.
 */
export async function signIn(payload: LoginPayload): Promise<AuthUser> {
	const result = await authService.login(payload)
	const { user, locked } = store.getState().auth
	const continues = locked && sameAccount(user, result.user)
	if (!continues) {
		await wipe()
		if (locked) store.dispatch(signedOut())
	}
	tokenHolder.set(result.token)
	expiresAt = Date.now() + tokenLifetime(result.token)
	setLocale(result.user.business)
	await sessionStorage.write({ token: result.token, user: result.user, expiresAt })
	if (!continues) await saveDataFor(result.user)
	store.dispatch(signedIn(result.user))
	checkExpiry()
	if (continues) void queryClient.invalidateQueries()
	return result.user
}

/** After a password change the server ends older sessions and sends this phone a new token. */
export async function replaceToken(token: string): Promise<void> {
	const { user } = store.getState().auth
	if (!user) return
	tokenHolder.set(token)
	expiresAt = Date.now() + tokenLifetime(token)
	await sessionStorage.write({ token, user, expiresAt })
	checkExpiry()
}

export async function signOut(): Promise<void> {
	const user = store.getState().auth.user
	// signing out of a support session ends it on the server, so its token can never be used again
	if (user?.impersonation && tokenHolder.get()) {
		try {
			await authService.endSupportSession(user.id)
		} catch {
			// offline or already ended: the session also ends by itself within 60 minutes
		}
	}
	await wipe()
	store.dispatch(signedOut())
}

/**
 * Starts a CloudHouse support session with a one-time code from the console. It never continues an earlier session
 * and never shares saved data with one: the phone starts clean, and is wiped again when the support session ends.
 */
export async function signInWithSupportCode(code: string): Promise<AuthUser> {
	const result = await authService.supportLogin(code.trim())
	await wipe()
	if (store.getState().auth.locked) store.dispatch(signedOut())
	tokenHolder.set(result.token)
	expiresAt = Date.now() + tokenLifetime(result.token)
	setLocale(result.user.business)
	await sessionStorage.write({ token: result.token, user: result.user, expiresAt })
	await saveDataFor(result.user)
	store.dispatch(signedIn(result.user))
	checkExpiry()
	return result.user
}
