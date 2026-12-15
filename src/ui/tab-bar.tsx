import type { Tabs } from "expo-router/js-tabs"
import type { ComponentProps } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { colors, fonts } from "@/theme/theme"
import { Icon } from "./icon"
import type { IconName } from "./icon"
import { Txt } from "./text"

type Props = Parameters<NonNullable<ComponentProps<typeof Tabs>["tabBar"]>>[0]

const ICONS: Record<string, IconName> = { index: "dashboard", customers: "customers", invoices: "invoices", expenses: "expenses", settings: "filter" }

export function TabBar({ state, descriptors, emitter, navigateToTab }: Props) {
	const insets = useSafeAreaInsets()
	return (
		<View accessibilityRole="tablist" style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
			{state.routes.map((route, index) => {
				const active = state.index === index
				const label = descriptors[route.key].options.title ?? route.name
				const color = active ? colors.accent : colors.textMuted
				return (
					<Pressable
						key={route.key}
						accessibilityRole="tab"
						accessibilityLabel={label}
						accessibilityState={{ selected: active }}
						onPress={() => {
							const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true })
							if (!active && !event.defaultPrevented) navigateToTab(route.key)
						}}
						style={styles.tab}
					>
						<View style={[styles.pill, active && { backgroundColor: colors.accentSoft }]}>
							<Icon name={ICONS[route.name] ?? "document"} size={22} strokeWidth={1.8} color={color} />
						</View>
						<Txt v="tiny" color={color} numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ fontFamily: active ? fonts.semibold : fonts.medium }}>
							{label}
						</Txt>
					</Pressable>
				)
			})}
		</View>
	)
}

const styles = StyleSheet.create({
	bar: { flexDirection: "row", justifyContent: "space-around", backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 8, paddingHorizontal: 6 },
	tab: { flex: 1, maxWidth: 140, alignItems: "center", gap: 4, minHeight: 50 },
	pill: { width: 56, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
})
