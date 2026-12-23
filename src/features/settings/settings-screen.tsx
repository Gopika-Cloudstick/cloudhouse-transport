import Constants from "expo-constants"
import { router } from "expo-router"
import { View } from "react-native"

import { PERMISSIONS } from "@/core/permissions"
import { confirmAction } from "@/core/utils/confirm"
import { signOut } from "@/features/auth/session"
import { usePermission } from "@/hooks/use-session"
import { useAppSelector } from "@/store/store"
import { colors } from "@/theme/theme"
import type { Tone } from "@/theme/theme"
import { Avatar, IconTile, Pill } from "@/ui/controls"
import { Icon } from "@/ui/icon"
import type { IconName } from "@/ui/icon"
import { Card, ListRow, Screen, ScrollPage, SectionHeader, TabTitle } from "@/ui/layout"
import { Txt } from "@/ui/text"

interface Item {
	label: string
	note: string
	icon: IconName
	tone: Tone
	path: string
	shown: boolean
}

function Menu({ title, items }: { title: string; items: Item[] }) {
	const shown = items.filter((item) => item.shown)
	if (shown.length === 0) return null
	return (
		<>
			<SectionHeader title={title} />
			<Card padded={false}>
				{shown.map((item, index) => (
					<ListRow key={item.path} first={index === 0} label={`${item.label}. ${item.note}`} onPress={() => router.push(item.path)}>
						<IconTile icon={item.icon} tone={item.tone} />
						<View style={{ flex: 1 }}>
							<Txt v="strong">{item.label}</Txt>
							<Txt v="caption" style={{ marginTop: 2 }}>
								{item.note}
							</Txt>
						</View>
						<Icon name="right" size={18} color={colors.textMuted} />
					</ListRow>
				))}
			</Card>
		</>
	)
}

async function askSignOut(): Promise<void> {
	const confirmed = await confirmAction({ title: "Sign out", message: "Sign out of Cloudhouse Transport on this phone? Data saved for offline reading is removed.", confirmLabel: "Sign out", danger: true })
	if (confirmed) await signOut()
}

export function SettingsScreen() {
	const user = useAppSelector((state) => state.auth.user)
	const maySettings = usePermission(PERMISSIONS.settingsManage)
	const mayStaff = usePermission(PERMISSIONS.staffManage)
	const mayCategories = usePermission(PERMISSIONS.expenseCategoryManage)
	if (!user) return null
	return (
		<Screen header={<TabTitle title="Settings" />}>
			<ScrollPage>
				<Card style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
					<Avatar name={user.name || user.email} dark />
					<View style={{ flex: 1 }}>
						<Txt v="name">{user.name}</Txt>
						<Txt v="muted">{user.email}</Txt>
					</View>
					<Pill label="Staff" tone="accent" />
				</Card>
				<Menu
					title="Business"
					items={[
						{ label: "Company & bank details", note: "Printed on every invoice", icon: "building", tone: "accent", path: "/settings/company", shown: maySettings },
						{ label: "Invoice numbering", note: "Prefix, digits and the next number", icon: "hash", tone: "accent", path: "/settings/invoice-number", shown: maySettings },
						{ label: "Expense categories", note: "Add, rename or switch off categories", icon: "tag", tone: "warning", path: "/expenses/categories", shown: mayCategories },
						{ label: "Staff", note: "Who can sign in to the app", icon: "customers", tone: "success", path: "/staff", shown: mayStaff },
						{ label: "Support access", note: "When CloudHouse support signed in, and why", icon: "lock", tone: "neutral", path: "/settings/support", shown: maySettings },
					]}
				/>
				<Menu title="Your account" items={[{ label: "Change password", note: "Other devices are signed out", icon: "key", tone: "neutral", path: "/settings/password", shown: true }]} />
				<Card padded={false}>
					<ListRow first onPress={() => void askSignOut()} label="Sign out">
						<IconTile icon="signOut" tone="danger" />
						<Txt v="strong" color={colors.danger} style={{ flex: 1 }}>
							Sign out
						</Txt>
					</ListRow>
				</Card>
				{/* a long press opens Developer tools, which asks for the DevTools PIN set in the CloudHouse console */}
				<Txt v="caption" align="center" style={{ marginTop: 4 }} onLongPress={() => router.push("/settings/developer")}>
					Cloudhouse Transport · version {Constants.expoConfig?.version ?? "1.0.0"}
				</Txt>
			</ScrollPage>
		</Screen>
	)
}
