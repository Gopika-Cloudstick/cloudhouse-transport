import { StyleSheet, Text } from "react-native"
import type { TextProps, TextStyle } from "react-native"

import { colors, fonts } from "@/theme/theme"

const styles = StyleSheet.create({
	title: { fontFamily: fonts.displayBold, fontSize: 30, letterSpacing: -0.6, color: colors.ink },
	sheetTitle: { fontFamily: fonts.displayBold, fontSize: 20, letterSpacing: -0.2, color: colors.ink },
	header: { fontFamily: fonts.display, fontSize: 17, color: colors.ink },
	section: { fontFamily: fonts.bold, fontSize: 16, color: colors.ink },
	hero: { fontFamily: fonts.display, fontSize: 42, lineHeight: 48, letterSpacing: -0.8, color: colors.ink },
	amountXL: { fontFamily: fonts.display, fontSize: 32, letterSpacing: -0.6, color: colors.ink },
	amountL: { fontFamily: fonts.display, fontSize: 20, letterSpacing: -0.2, color: colors.ink },
	amount: { fontFamily: fonts.display, fontSize: 16, color: colors.ink },
	amountS: { fontFamily: fonts.display, fontSize: 14, color: colors.ink },
	strong: { fontFamily: fonts.semibold, fontSize: 14, color: colors.ink },
	name: { fontFamily: fonts.semibold, fontSize: 16, color: colors.ink },
	body: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.ink },
	label: { fontFamily: fonts.semibold, fontSize: 13, color: colors.textLabel },
	muted: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: colors.textMuted },
	caption: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 16, color: colors.textMuted },
	tiny: { fontFamily: fonts.regular, fontSize: 11, color: colors.textMuted },
	error: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: colors.danger },
})

export type TextVariant = keyof typeof styles

interface Props extends TextProps {
	v?: TextVariant
	color?: string
	align?: TextStyle["textAlign"]
}

/** All text in the app. It follows the phone's text size, up to a limit where the layouts still hold. */
export function Txt({ v = "body", color, align, style, ...rest }: Props) {
	const isHeading = v === "title" || v === "sheetTitle" || v === "header" || v === "section"
	return <Text maxFontSizeMultiplier={1.4} accessibilityRole={isHeading ? "header" : undefined} {...rest} style={[styles[v], color ? { color } : null, align ? { textAlign: align } : null, style]} />
}
