import Constants from "expo-constants"

export const APP_VARIANT: string = Constants.expoConfig?.extra?.variant ?? "development"

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "")

/** Why the app cannot talk to its server, or "" when the address is usable. Only development builds may use plain HTTP. */
export function apiUrlProblem(url: string = API_URL, variant: string = APP_VARIANT): string {
	if (url === "") return "The server address is not set. Set EXPO_PUBLIC_API_URL before building the app."
	if (/your-address/i.test(url)) return "The server address is still the example one. Stop the app server and start it with npm run phone."
	if (variant !== "development" && !url.startsWith("https://")) return "The server address must start with https://."
	return ""
}
