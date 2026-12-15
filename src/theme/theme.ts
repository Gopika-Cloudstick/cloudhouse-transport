// Values from design/DESIGN_SPEC.md. That file decides how the app looks.
export const colors = {
	ink: "#0B1220",
	accent: "#2A4FE0",
	accentPressed: "#2140BC",
	accentSoft: "#E8EEFF",
	accentLight: "#8FA8FF",
	chartBilled: "#6F8CF0",
	ground: "#F3F5F9",
	card: "#FFFFFF",
	line: "#E4E8F0",
	inputLine: "#D5DBE6",
	inputBg: "#F7F8FB",
	track: "#EEF1F8",
	textMuted: "#5B6577",
	textLabel: "#2E3748",
	placeholder: "#6B7385",
	onInkMuted: "#AEB8CF",
	onInkText: "#C3CBDD",
	switchOff: "#C9D0DE",
	danger: "#B3261E",
	dangerSoft: "#FDE7E5",
	warning: "#8A5200",
	warningSoft: "#FFF0D1",
	success: "#0B6B43",
	successSoft: "#E2F4EA",
	neutral: "#3B4A66",
	neutralSoft: "#E8ECF4",
	backdrop: "rgba(11,18,32,0.55)",
} as const

/** Inter for text, Space Grotesk (display) for titles and amounts. */
export const fonts = {
	regular: "Inter_400Regular",
	medium: "Inter_500Medium",
	semibold: "Inter_600SemiBold",
	bold: "Inter_700Bold",
	displayMedium: "SpaceGrotesk_500Medium",
	display: "SpaceGrotesk_600SemiBold",
	displayBold: "SpaceGrotesk_700Bold",
} as const

export const radius = { card: 20, hero: 24, sheet: 28, input: 14, button: 16, pill: 999 } as const

export const SCREEN_PADDING = 20
/** Content stays readable on tablets and in landscape. */
export const MAX_WIDTH = 720

export type Tone = "danger" | "warning" | "success" | "neutral" | "accent"

export const tones: Record<Tone, { fg: string; bg: string }> = {
	danger: { fg: colors.danger, bg: colors.dangerSoft },
	warning: { fg: colors.warning, bg: colors.warningSoft },
	success: { fg: colors.success, bg: colors.successSoft },
	neutral: { fg: colors.neutral, bg: colors.neutralSoft },
	accent: { fg: colors.accent, bg: colors.accentSoft },
}
