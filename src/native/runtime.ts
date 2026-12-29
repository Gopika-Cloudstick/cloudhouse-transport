import Constants, { ExecutionEnvironment } from "expo-constants"
import { Platform, TurboModuleRegistry } from "react-native"

const inTests = process.env.JEST_WORKER_ID !== undefined
const expoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient || Constants.appOwnership === "expo"

/**
 * Whether a native module is part of this app. Expo Go is a fixed app without react-native-mmkv and react-native-share,
 * so asking the app itself is more reliable than guessing from how Metro was started or how Expo Go names itself.
 */
export function hasNativeModule(name: string): boolean {
	if (inTests) return true
	// a browser has no native modules: the stand-ins are used (memory only)
	if (Platform.OS === "web") return false
	if (expoGo) return false
	return TurboModuleRegistry.get(name) != null
}
