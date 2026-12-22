// The console token lives in sessionStorage only: it is gone when the tab closes and is never shared between tabs.
const TOKEN_KEY = "chp.platform.token"
const EXPIRES_KEY = "chp.platform.expires"

export interface StoredSession {
	token: string
	expiresAt: number
}

export function readSession(now = Date.now()): StoredSession | null {
	const token = sessionStorage.getItem(TOKEN_KEY)
	const expiresAt = Number(sessionStorage.getItem(EXPIRES_KEY) ?? 0)
	if (!token || !expiresAt || expiresAt <= now) {
		clearSession()
		return null
	}
	return { token, expiresAt }
}

export function writeSession(token: string, expiresInSeconds: number, now = Date.now()): StoredSession {
	const expiresAt = now + expiresInSeconds * 1000
	sessionStorage.setItem(TOKEN_KEY, token)
	sessionStorage.setItem(EXPIRES_KEY, String(expiresAt))
	return { token, expiresAt }
}

export function clearSession() {
	sessionStorage.removeItem(TOKEN_KEY)
	sessionStorage.removeItem(EXPIRES_KEY)
}
