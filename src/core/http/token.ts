/** The sign-in token in memory. The saved copy lives in the phone's secure storage (see storage/session-storage.ts). */
let token: string | null = null
let onUnauthorized: () => void = () => {}

export const tokenHolder = {
	get: () => token,
	set: (next: string | null) => {
		token = next
	},
	/** Called when the server refuses the current token. */
	setUnauthorizedHandler: (handler: () => void) => {
		onUnauthorized = handler
	},
	/** `used` is the token the refused request carried: a late answer to an old session must not end a new one. */
	reportUnauthorized: (used: string) => {
		if (token !== null && used === token) onUnauthorized()
	},
}

const TWELVE_HOURS = 12 * 60 * 60 * 1000

/**
 * How long a new token is valid, in milliseconds. Uses the difference between the token's own times, so a phone clock
 * that is wrong does not end the session early.
 */
export function tokenLifetime(value: string): number {
	try {
		const part = value.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")
		const claims = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "="))) as { exp?: number; iat?: number }
		if (claims.exp && claims.iat && claims.exp > claims.iat) return (claims.exp - claims.iat) * 1000
	} catch {
		// not a readable token: use the server's documented lifetime
	}
	return TWELVE_HOURS
}
