import { Platform } from "react-native"
import * as SecureStore from "expo-secure-store"

/** The phone's secure storage (Keychain / Keystore). In a browser (the console's "Login as" window) there is none: values
 * live in that window's session storage, which the browser drops when the window closes. */
const web = Platform.OS === "web"

export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY
export type SecureStoreOptions = SecureStore.SecureStoreOptions

export async function getItemAsync(key: string, options?: SecureStoreOptions): Promise<string | null> {
	if (web) return globalThis.sessionStorage?.getItem(key) ?? null
	return SecureStore.getItemAsync(key, options)
}

export async function setItemAsync(key: string, value: string, options?: SecureStoreOptions): Promise<void> {
	if (web) return globalThis.sessionStorage?.setItem(key, value)
	return SecureStore.setItemAsync(key, value, options)
}

export async function deleteItemAsync(key: string, options?: SecureStoreOptions): Promise<void> {
	if (web) return globalThis.sessionStorage?.removeItem(key)
	return SecureStore.deleteItemAsync(key, options)
}
