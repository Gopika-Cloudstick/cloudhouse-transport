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
		<View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 14), paddingLeft: Math.max(insets.left, 16), paddingRight: Math.max(insets.right, 16) }]}>
			<View accessibilityRole="tablist" style={styles.bar}>
				{state.routes.map((route, index) => {
					const active = state.index === index
					const label = descriptors[route.key].options.title ?? route.name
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
							style={[styles.tab, active ? styles.tabActive : styles.tabIdle]}
						>
							<Icon name={ICONS[route.name] ?? "document"} size={22} color={active ? colors.ink : colors.tabIdle} />
							{active ? (
								<Txt v="label" color={colors.ink} numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ fontFamily: fonts.bold }}>
									{label}
								</Txt>
							) : null}
						</Pressable>
					)
				})}
			</View>
		</View>
	)
}

const styles = StyleSheet.create({
	wrap: { backgroundColor: colors.ground, paddingTop: 8, alignItems: "center" },
	bar: { flexDirection: "row", alignItems: "center", width: "100%", maxWidth: 520, height: 62, paddingHorizontal: 8, gap: 4, backgroundColor: colors.ink, borderRadius: 31, boxShadow: "0 12px 28px rgba(20,18,58,0.30)" },
	tab: { height: 46, minWidth: 46, borderRadius: 23, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
	tabActive: { flex: 1, backgroundColor: "#FFFFFF", paddingHorizontal: 8 },
	tabIdle: { width: 46 },
})
