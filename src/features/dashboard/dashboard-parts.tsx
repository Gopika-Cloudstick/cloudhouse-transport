import { Pressable, StyleSheet, View } from "react-native"

import type { PeriodKey } from "@/core/utils/period"
import { colors } from "@/theme/theme"
import { Txt } from "@/ui/text"

export interface PeriodChoice {
	period: PeriodKey
	from: string
	to: string
	setPeriod: (period: PeriodKey) => void
	setFrom: (value: string) => void
	setTo: (value: string) => void
	/** The chosen period in words. */
	label: string
}

export interface TabItem<T extends string> {
	value: T
	label: string
}

/** Pill switch between a few short lists. */
export function TabSwitch<T extends string>({ tabs, value, onChange }: { tabs: TabItem<T>[]; value: T; onChange: (value: T) => void }) {
	return (
		<View accessibilityRole="tablist" style={styles.tabs}>
			{tabs.map((tab) => {
				const active = tab.value === value
				return (
					<Pressable key={tab.value} accessibilityRole="tab" accessibilityState={{ selected: active }} onPress={() => onChange(tab.value)} style={[styles.tab, active && styles.tabActive]}>
												<Txt v="label" color={active ? "#FFFFFF" : colors.subtle}>
							{tab.label}
						</Txt>
					</Pressable>
				)
			})}
		</View>
	)
}

export function EmptyRow({ text }: { text: string }) {
	return (
		<Txt v="muted" align="center" style={{ paddingVertical: 24 }}>
			{text}
		</Txt>
	)
}

const styles = StyleSheet.create({
	tabs: { flexDirection: "row", backgroundColor: colors.inputBg, borderRadius: 22, padding: 4 },
	tab: { flex: 1, minHeight: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
	tabActive: { backgroundColor: colors.ink },
})
