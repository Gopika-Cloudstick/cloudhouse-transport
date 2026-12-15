import type { ExpoConfig } from "expo/config"

// development: local backend over plain HTTP is allowed. preview / production: HTTPS only.
const variant = process.env.APP_VARIANT ?? "development"
const isDevelopment = variant === "development"

if (!isDevelopment && !process.env.EXPO_PUBLIC_API_URL?.startsWith("https://")) throw new Error(`Set EXPO_PUBLIC_API_URL to the https:// address of the API for a ${variant} build`)

// Temporary identifier (decision D7). It must be final before the first store upload: it cannot change afterwards.
const APP_ID = "com.cloudhouse.transport"

const config: ExpoConfig = {
	name: isDevelopment ? "Cloudhouse (dev)" : "Cloudhouse Transport",
	slug: "cloudhouse-transport",
	version: "1.0.0",
	platforms: ["ios", "android"],
	scheme: "cloudhouse",
	orientation: "default",
	userInterfaceStyle: "light",
	icon: "./assets/icon.png",
	ios: {
		bundleIdentifier: isDevelopment ? APP_ID + ".dev" : APP_ID,
		supportsTablet: true,
		infoPlist: {
			ITSAppUsesNonExemptEncryption: false,
			LSApplicationQueriesSchemes: ["whatsapp", "mailto", "tel"],
			...(isDevelopment ? { NSAppTransportSecurity: { NSAllowsLocalNetworking: true } } : {}),
		},
	},
	android: {
		package: isDevelopment ? APP_ID + ".dev" : APP_ID,
		adaptiveIcon: { foregroundImage: "./assets/android-icon-foreground.png", monochromeImage: "./assets/android-icon-monochrome.png", backgroundColor: "#FFFFFF" },
		// saved session and cached business data must not leave the phone through a cloud backup
		allowBackup: false,
		blockedPermissions: ["android.permission.RECORD_AUDIO", "android.permission.SYSTEM_ALERT_WINDOW"],
	},
	plugins: [
		"expo-router",
		["expo-build-properties", { android: { usesCleartextTraffic: isDevelopment } }],
		["expo-splash-screen", { image: "./assets/splash-icon.png", imageWidth: 150, backgroundColor: "#0B1220" }],
		"expo-secure-store",
		"expo-font",
		"expo-image",
		"expo-sharing",
		"expo-mail-composer",
		["expo-image-picker", { cameraPermission: "Take photos of bills and receipts to attach them to an expense.", photosPermission: "Choose photos of bills and receipts to attach them to an expense.", microphonePermission: false }],
		// the options are required: this plugin stops the build when it is listed without them
		["react-native-share", { ios: ["whatsapp"], android: ["com.whatsapp", "com.whatsapp.w4b"] }],
	],
	experiments: { typedRoutes: false },
	extra: { variant },
}

export default config
