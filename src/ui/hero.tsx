import { currencyCode } from "@/core/utils/format"
import type { ReactNode } from "react"
import { StyleSheet, View } from "react-native"
import type { StyleProp, ViewStyle } from "react-native"

import { colors, fonts, radius } from "@/theme/theme"
import type { Tone } from "@/theme/theme"
import { Glow } from "./gradient"
import { Txt } from "./text"

/** The dark panel at the top of a screen. */
export function HeroCard({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
	return (
		<View style={[styles.hero, style]}>
			<Glow base={colors.ink} />
			{children}
		</View>
	)
}

/** Amount on a dark card: small currency, large figure, smaller decimals. */
export function HeroAmount({ whole, decimals, label, size = "hero" }: { whole: string; decimals: string; label: string; size?: "hero" | "large" }) {
	const large = size === "large"
	return (
		<View accessible accessibilityLabel={label} style={styles.amountRow}>
			<Txt color={colors.onInkMuted} style={[styles.currency, large && { fontSize: 15 }]}>
				{currencyCode()}
			</Txt>
			<Txt v={large ? "amountXL" : "hero"} color="#FFFFFF" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={styles.whole}>
				{whole}
			</Txt>
			{decimals ? (
				<Txt color={colors.onInkMuted} style={[styles.decimals, large && { fontSize: 18 }]}>
					{"." + decimals}
				</Txt>
			) : null}
		</View>
	)
}

const PILL: Record<Tone, { fg: string; bg: string }> = {
	danger: { fg: colors.onInkBad, bg: "rgba(255,180,174,0.16)" },
	warning: { fg: colors.onInkWarn, bg: "rgba(243,177,34,0.18)" },
	success: { fg: colors.onInkGood, bg: "rgba(110,224,168,0.16)" },
	neutral: { fg: colors.onInkText, bg: colors.onInkChip },
	muted: { fg: colors.onInkText, bg: colors.onInkChip },
	accent: { fg: colors.onInkText, bg: colors.onInkChip },
}

/** A status on a dark card: dot and word, never colour alone. */
export function HeroPill({ label, tone }: { label: string; tone: Tone }) {
	return (
		<View style={[styles.pill, { backgroundColor: PILL[tone].bg }]}>
			<View style={[styles.mark, { backgroundColor: PILL[tone].fg }]} />
			<Txt v="caption" color={PILL[tone].fg} style={{ fontFamily: fonts.bold }}>
				{label}
			</Txt>
		</View>
	)
}

/** Two figures side by side under a line, such as Paid and Balance. */
export function HeroFigures({ items }: { items: { label: string; value: string }[] }) {
	return (
		<View style={styles.figures}>
			{items.map((item, index) => (
				<View key={item.label} accessible style={[{ flex: 1 }, index > 0 && styles.figureSide]}>
					<Txt v="caption" color={colors.onInkMuted}>
						{item.label}
					</Txt>
					<Txt v="amount" color="#FFFFFF" numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: fonts.semibold, marginTop: 2 }}>
						{item.value}
					</Txt>
				</View>
			))}
		</View>
	)
}

const styles = StyleSheet.create({
	hero: { backgroundColor: colors.ink, borderRadius: radius.hero, overflow: "hidden", paddingHorizontal: 20, paddingTop: 18, paddingBottom: 20 },
	amountRow: { flexDirection: "row", alignItems: "baseline", gap: 6, marginTop: 4 },
	whole: { flexShrink: 1 },
	currency: { fontFamily: fonts.displayMedium, fontSize: 16, lineHeight: 22, letterSpacing: 0 },
	decimals: { fontFamily: fonts.display, fontSize: 20, lineHeight: 26 },
	pill: { flexDirection: "row", alignItems: "center", gap: 6, height: 28, paddingHorizontal: 12, borderRadius: 14 },
	mark: { width: 6, height: 6, borderRadius: 3 },
	figures: { flexDirection: "row", marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.onInkFaint },
	figureSide: { paddingLeft: 16, borderLeftWidth: 1, borderLeftColor: colors.onInkFaint },
})
