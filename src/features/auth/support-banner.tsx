import type { ReactNode } from "react"
import { Platform, StyleSheet, View } from "react-native"
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context"

import { confirmAction } from "@/core/utils/confirm"
import { formatDate, formatDateTime } from "@/core/utils/format"
import { useAppSelector } from "@/store/store"
import { colors } from "@/theme/theme"
import { Button } from "@/ui/controls"
import { Icon } from "@/ui/icon"
import { Txt } from "@/ui/text"
import { signOut } from "./session"

async function endSupport(): Promise<void> {
	const confirmed = await confirmAction({
		title: "End support session",
		message: "CloudHouse support will be signed out of this phone and everything it opened is erased.",
		confirmLabel: "End session",
		danger: true,
	})
	if (confirmed) await signOut()
}

/**
 * While CloudHouse support is signed in as a member (login-as), every screen shows who it is, the access and the end
 * time, with a way to end it. There is no way to hide it. A payment reminder shows the same way while the business's
 * subscription is past due (optional billing pack). Screens below get the banners' place as their top edge.
 */
export function SupportFrame({ children }: { children: ReactNode }) {
	// On a phone there is no way to hide it. The browser window is the console's own "Login as" preview, opened by the
	// support person themselves, so it shows the app as the business sees it, without the banner.
	const impersonation = useAppSelector((state) => state.auth.user?.impersonation ?? null)
	const support = Platform.OS === "web" ? null : impersonation
	const subscription = useAppSelector((state) => state.auth.user?.subscription ?? null)
	const name = useAppSelector((state) => state.auth.user?.name ?? "")
	const insets = useSafeAreaInsets()
	const pastDue = subscription?.status === "past_due"
	if (!support && !pastDue) return <>{children}</>
	return (
		<View style={{ flex: 1 }}>
			{pastDue ? (
				<View testID="billing-banner" accessibilityRole="alert" style={[styles.billing, { paddingTop: insets.top + 8 }]}>
					<Icon name="alert" size={18} color="#FFFFFF" />
					<Txt v="caption" color="#FFFFFF" style={{ flex: 1 }}>
						Your CloudHouse subscription payment is overdue
						{subscription?.grace_ends ? `. Please pay by ${formatDate(subscription.grace_ends)} to keep using the app` : ""}. Contact CloudHouse to pay.
					</Txt>
				</View>
			) : null}
			{support ? (
				<View testID="support-banner" accessibilityRole="alert" style={[styles.banner, { paddingTop: (pastDue ? 0 : insets.top) + 8 }]}>
					<Icon name="alert" size={18} color="#FFFFFF" />
					<View style={{ flex: 1 }}>
						<Txt v="strong" color="#FFFFFF">
							Support session · {support.mode === "write" ? "changes allowed" : "read-only"}
						</Txt>
						<Txt v="caption" color="#FFFFFF">
							{support.admin_name || support.admin_email} (CloudHouse) is signed in as {name} · ends {formatDateTime(support.expires_at)}
						</Txt>
					</View>
					<Button small kind="dangerOutline" label="End" accessibilityLabel="End support session" onPress={() => void endSupport()} />
				</View>
			) : null}
			<SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
				<View style={{ flex: 1 }}>{children}</View>
			</SafeAreaInsetsContext.Provider>
		</View>
	)
}

const styles = StyleSheet.create({
	billing: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingBottom: 8, backgroundColor: colors.warning },
	banner: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingBottom: 8, backgroundColor: colors.danger },
})
