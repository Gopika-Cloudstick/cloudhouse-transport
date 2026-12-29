import * as SecureStore from "@/native/secure-store"

import type { AuthUser } from "@/core/types/auth-types"

// The only place the sign-in token is saved: the phone's secure storage (Keychain / Keystore).

export interface SavedSession {
	token: string
	user: AuthUser
	/** When the token stops working, on this phone's clock (milliseconds). */
	expiresAt: number
}

const KEY = "cloudhouse.session"
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }

export const sessionStorage = {
	async read(): Promise<SavedSession | null> {
		try {
			const raw = await SecureStore.getItemAsync(KEY, OPTIONS)
			if (!raw) return null
			const saved = JSON.parse(raw) as SavedSession
			return saved.token && saved.user?.id && saved.expiresAt ? saved : null
		} catch {
			// unreadable after a phone restore, for example: the user signs in again
			return null
		}
	},
	async write(session: SavedSession): Promise<void> {
		await SecureStore.setItemAsync(KEY, JSON.stringify(session), OPTIONS)
	},
	async clear(): Promise<void> {
		await SecureStore.deleteItemAsync(KEY, OPTIONS).catch(() => undefined)
	},
}
