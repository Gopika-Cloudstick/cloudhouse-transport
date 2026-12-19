import type RealShare from "react-native-share"

import standIn, { Social as standInSocial } from "@/expo-go/share"
import { hasNativeModule } from "./runtime"

const inExpoGo = !hasNativeModule("RNShare")

type ShareModule = typeof import("react-native-share")

// The real package is only loaded outside Expo Go; its native module does not exist in Expo Go.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const real = (): ShareModule => require("react-native-share") as ShareModule

const Share = {
	open: (options) => (inExpoGo ? standIn.open(options as never).then(() => ({ success: true, message: "" })) : real().default.open(options)),
	shareSingle: (options) => (inExpoGo ? standIn.shareSingle(options as never).then(() => ({ success: true, message: "" })) : real().default.shareSingle(options)),
} as Pick<typeof RealShare, "open" | "shareSingle">

export const Social = {
	get Whatsapp() {
		return inExpoGo ? (standInSocial.Whatsapp as ShareModule["Social"]["Whatsapp"]) : real().Social.Whatsapp
	},
} as Pick<ShareModule["Social"], "Whatsapp">

export default Share
