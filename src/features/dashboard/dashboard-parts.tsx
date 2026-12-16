import { StyleSheet, View } from "react-native"

import type { PeriodKey } from "@/core/utils/period"
import { colors, radius } from "@/theme/theme"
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

interface StatTileProps {
	label: string
	value: string
	note: string
	/** Shows the amount in red, for a negative balance or an overdue amount. */
	bad?: boolean
}

export function StatTile({ label, value, note, bad = false }: StatTileProps) {
	return (
		<View accessible accessibilityLabel={`${label}, ${value}. ${note}`} style={styles.tile}>
			<Txt v="caption">{label}</Txt>
			<Txt v="amountL" numberOfLines={1} adjustsFontSizeToFit color={bad ? colors.danger : colors.ink} style={styles.value}>
				{value}
			</Txt>
			<Txt v="caption" color={colors.subtle} numberOfLines={2}>
				{note}
			</Txt>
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
	tile: { flexBasis: "47%", flexGrow: 1, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, padding: 16 },
	value: { marginTop: 4, marginBottom: 2 },
})
