import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister"
import { persistQueryClient } from "@tanstack/react-query-persist-client"

import { tokenHolder, tokenLifetime } from "@/core/http/token"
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
 * Whether two users are the same account. The id alone is not enough: another server (or a new database) numbers its
 * users from 1 again, and its user 1 must not see what the old user 1 left on this phone.
 */
function sameAccount(a: AuthUser | null | undefined, b: AuthUser): boolean {
	return !!a && a.id === b.id && a.email.trim().toLowerCase() === b.email.trim().toLowerCase()
}

async function saveDataFor(account: AuthUser): Promise<void> {
	stopSaving?.()
	stopSaving = undefined
	try {
		const cache = await openCache()
		const persister = createSyncStoragePersister({
			storage: { getItem: (key) => cache.getString(key) ?? null, setItem: (key, value) => cache.set(key, value), removeItem: (key) => void cache.remove(key) },
			key: "queries",
			throttleTime: 2000,
		})
		// data saved for another account (see sameAccount), or by another version of this format, is thrown away
		const buster = "v2:" + account.id + ":" + account.email.trim().toLowerCase()
		const [stop, restored] = persistQueryClient({ queryClient, persister, maxAge: CACHE_LIFETIME, buster })
		stopSaving = stop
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
	clearCache()
	clearTemporaryFiles()
	await sessionStorage.clear()
}

/** Runs once when the app opens: continues the saved session when there is one. */
export async function startSession(): Promise<void> {
	tokenHolder.setUnauthorizedHandler(expire)
	if (isFirstLaunch()) await sessionStorage.clear()
	const saved = await sessionStorage.read()
	if (!saved || saved.expiresAt <= Date.now()) {
		await wipe()
		store.dispatch(signedOut())
		return
	}
	tokenHolder.set(saved.token)
	expiresAt = saved.expiresAt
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
		if (!token || fresh.id !== store.getState().auth.user?.id) return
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
	await wipe()
	store.dispatch(signedOut())
}
