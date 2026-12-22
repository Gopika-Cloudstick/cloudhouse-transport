import { Stack } from "expo-router"

import { SupportFrame } from "@/features/auth/support-banner"
import { colors } from "@/theme/theme"

// Forms rise from the bottom. They are ordinary screens, not native modals: the sign-in screen must be able to cover
// them when the session ends (see src/ui/overlay.tsx).
const form = { animation: "slide_from_bottom" } as const

export default function SignedInLayout() {
	return (
		<SupportFrame>
			<Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.ground }, animation: "slide_from_right" }}>
				<Stack.Screen name="(tabs)" />
				<Stack.Screen name="customers/new" options={form} />
				<Stack.Screen name="customers/[customerId]/edit" options={form} />
				<Stack.Screen name="invoices/new" options={form} />
				<Stack.Screen name="invoices/[invoiceId]/edit" options={form} />
				<Stack.Screen name="expenses/new" options={form} />
				<Stack.Screen name="expenses/[expenseId]/edit" options={form} />
				<Stack.Screen name="staff/new" options={form} />
			</Stack>
		</SupportFrame>
	)
}
