import { StyleSheet, View } from "react-native"

import { colors } from "@/theme/theme"
import { Txt } from "@/ui/text"

/** Up to three figures side by side on a grey panel, such as Total, Paid and Balance. */
export function SummaryBox({ items }: { items: { label: string; value: string; strong?: boolean }[] }) {
	return (
		<View style={styles.box}>
			{items.map((item) => (
				<View key={item.label} style={{ flex: 1 }} accessible>
					<Txt v="tiny">{item.label}</Txt>
					<Txt v="amountS" color={item.strong ? colors.accent : colors.ink} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ marginTop: 2 }}>
						{item.value}
					</Txt>
				</View>
			))}
		</View>
	)
}

const styles = StyleSheet.create({
	box: { flexDirection: "row", gap: 8, backgroundColor: colors.ground, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12 },
})
