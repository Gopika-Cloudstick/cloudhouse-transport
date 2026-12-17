import type { MMKV } from "react-native-mmkv"

import { createMMKV as createStandIn } from "@/expo-go/mmkv"
import { hasNativeModule } from "./runtime"

export type { MMKV }

/** react-native-mmkv in a build of this app; an in-memory stand-in in Expo Go. The real package is only loaded outside Expo Go. */
export function createMMKV(options: { id: string; encryptionKey?: string; encryptionType?: "AES-128" | "AES-256" }): MMKV {
	if (!hasNativeModule("NitroModules")) return createStandIn(options) as unknown as MMKV
	// eslint-disable-next-line @typescript-eslint/no-require-imports
	return (require("react-native-mmkv") as typeof import("react-native-mmkv")).createMMKV(options)
}
