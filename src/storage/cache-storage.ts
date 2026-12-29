import * as Crypto from "expo-crypto"
import * as SecureStore from "@/native/secure-store"
import { createMMKV } from "@/native/mmkv"
import type { MMKV } from "@/native/mmkv"

// Business data kept for offline reading. It is encrypted, and the key is in the phone's secure storage.

const KEY_NAME = "cloudhouse.cache-key"
const CACHE_ID = "cloudhouse.cache"
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }

let cache: MMKV | null = null

async function encryptionKey(): Promise<string> {
	const saved = await SecureStore.getItemAsync(KEY_NAME, OPTIONS).catch(() => null)
	if (saved) return saved
	const bytes = await Crypto.getRandomBytesAsync(16)
	const key = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
	await SecureStore.setItemAsync(KEY_NAME, key, OPTIONS)
	return key
}

export async function openCache(): Promise<MMKV> {
	cache ??= createMMKV({ id: CACHE_ID, encryptionKey: await encryptionKey(), encryptionType: "AES-256" })
	return cache
}

/** Removes the saved copy. Opens the store first, so data left by an earlier run (an expired session) goes too. */
export async function clearCache(): Promise<void> {
	try {
		;(await openCache()).clearAll()
	} catch {
		// the store cannot be opened: what it holds cannot be read either
	}
}

/**
 * iOS keeps secure storage when an app is deleted. A marker in normal storage tells a fresh installation apart, so an
 * old session never comes back after reinstalling.
 */
export function isFirstLaunch(): boolean {
	const flags = createMMKV({ id: "cloudhouse.flags" })
	if (flags.getBoolean("launched")) return false
	flags.set("launched", true)
	return true
}
