import "react-native-gesture-handler/jestSetup"

process.env.EXPO_PUBLIC_API_URL = "http://test.local/api/v1"

// animations are not what these tests check: animated views are plain views
jest.mock("react-native-reanimated", () => {
	const { View } = require("react-native")
	const effect = new Proxy({}, { get: () => () => effect })
	return {
		__esModule: true,
		default: { View, createAnimatedComponent: (component: unknown) => component },
		FadeIn: effect,
		FadeInDown: effect,
		FadeOut: effect,
		SlideInDown: effect,
		useSharedValue: (value: unknown) => {
			const shared = { value, get: () => shared.value, set: (next: unknown) => void (shared.value = next) }
			return shared
		},
		useAnimatedStyle: (style: () => unknown) => style(),
		interpolate: (_value: number, _input: number[], output: number[]) => output[0],
		Extrapolation: { CLAMP: "clamp", EXTEND: "extend", IDENTITY: "identity" },
		withTiming: (value: unknown) => value,
		makeMutable: (value: unknown) => ({ value }),
		withRepeat: (value: unknown) => value,
		cancelAnimation: () => undefined,
		runOnJS: (run: unknown) => run,
		Easing: { bezier: () => (t: number) => t, out: (ease: unknown) => ease, inOut: (ease: unknown) => ease, cubic: (t: number) => t, linear: (t: number) => t },
	}
})
// plain functions, not jest.fn(): the screen tests reset all mocks, which would leave the keyboard hook returning nothing
jest.mock("react-native-keyboard-controller", () => ({
	...require("react-native-keyboard-controller/jest"),
	KeyboardEvents: { addListener: () => ({ remove: () => undefined }) },
	useReanimatedKeyboardAnimation: () => ({ height: { value: 0 }, progress: { value: 0 } }),
}))
jest.mock("react-native-safe-area-context", () => {
	const { createContext, useContext } = jest.requireActual<typeof import("react")>("react")
	// readable and overridable like the real library
	const SafeAreaInsetsContext = createContext({ top: 0, right: 0, bottom: 0, left: 0 })
	return { SafeAreaInsetsContext, SafeAreaProvider: ({ children }: { children: unknown }) => children, useSafeAreaInsets: () => useContext(SafeAreaInsetsContext) }
})
jest.mock("react-native-share", () => ({ __esModule: true, default: { open: jest.fn(), shareSingle: jest.fn() }, Social: { Whatsapp: "whatsapp" } }))
jest.mock("react-native-webview", () => ({ WebView: "WebView" }))
jest.mock("expo-network", () => ({ getNetworkStateAsync: async () => ({ isConnected: true }), addNetworkStateListener: () => ({ remove: () => undefined }) }))
jest.mock("expo-crypto", () => ({ getRandomBytesAsync: async (size: number) => new Uint8Array(size).fill(7) }))

jest.mock("expo-secure-store", () => {
	const saved = new Map<string, string>()
	return {
		AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
		getItemAsync: async (key: string) => saved.get(key) ?? null,
		setItemAsync: async (key: string, value: string) => void saved.set(key, value),
		deleteItemAsync: async (key: string) => void saved.delete(key),
	}
})

jest.mock("react-native-mmkv", () => {
	const stores = new Map<string, Map<string, unknown>>()
	return {
		createMMKV: ({ id }: { id: string }) => {
			const data = stores.get(id) ?? new Map<string, unknown>()
			stores.set(id, data)
			return {
				getString: (key: string) => data.get(key),
				getBoolean: (key: string) => data.get(key),
				set: (key: string, value: unknown) => void data.set(key, value),
				remove: (key: string) => data.delete(key),
				clearAll: () => data.clear(),
			}
		},
	}
})

jest.mock("expo-router", () => ({
	router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
	useLocalSearchParams: () => ({}),
	useFocusEffect: () => undefined,
	usePreventRemove: jest.fn(),
}))
