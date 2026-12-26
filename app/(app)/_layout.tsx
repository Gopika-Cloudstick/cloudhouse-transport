import { Stack } from "expo-router"
import { CardStyleInterpolators, Stack as JsStack } from "expo-router/js-stack"
import { Platform } from "react-native"

import { SupportFrame } from "@/features/auth/support-banner"
import { colors } from "@/theme/theme"

// Forms rise from the bottom. They are ordinary screens, not native modals: the sign-in screen must be able to cover
// them when the session ends (see src/ui/overlay.tsx).
const FORMS = ["customers/new", "customers/[customerId]/edit", "invoices/new", "invoices/[invoiceId]/edit", "expenses/new", "expenses/[expenseId]/edit", "staff/new"]

export default function SignedInLayout() {
	return <SupportFrame>{Platform.OS === "android" ? <AndroidStack /> : <NativeStack />}</SupportFrame>
}

function NativeStack() {
	return (
		<Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.ground }, animation: "slide_from_right" }}>
			<Stack.Screen name="(tabs)" />
			{FORMS.map((name) => (
				<Stack.Screen key={name} name={name} options={{ animation: "slide_from_bottom" }} />
			))}
		</Stack>
	)
}

/**
 * On Android the native stack drops a screen's content the moment it is closed, so the page vanished and a blank one slid
 * away. This stack keeps the closing screen drawn until it is off screen: closing is the opening played backwards.
 * It only reads its own `Screen`; options on the native stack's `Stack.Screen` would be ignored without a warning.
 */
function AndroidStack() {
	return (
		<JsStack screenOptions={{ headerShown: false, cardStyle: { backgroundColor: colors.ground }, animation: "slide_from_right" }}>
			<JsStack.Screen name="(tabs)" />
			{FORMS.map((name) => (
				<JsStack.Screen key={name} name={name} options={{ animation: "slide_from_bottom", cardStyleInterpolator: CardStyleInterpolators.forVerticalIOS }} />
			))}
		</JsStack>
	)
}
