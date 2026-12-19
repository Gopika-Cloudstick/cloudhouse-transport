// Values from design/Cloudhouse-Transport-mobile-UI-v2.html (the logo palette); the older design/DESIGN_SPEC.md no longer applies.
export const colors = {
	ink: "#14123A",
	accent: "#14123A",
	accentPressed: "#2B2960",
	accentSoft: "#F0F0F7",
	accentSoftPressed: "#E2E2EE",
	accentLight: "#FFFFFF",
	chartBilled: "#D8D9E6",
	ground: "#F5F5F9",
	card: "#FFFFFF",
	line: "#ECECF2",
	inputLine: "#E2E3EC",
	inputBg: "#FFFFFF",
	track: "#ECECF2",
	textMuted: "#6B7085",
	textLabel: "#14123A",
	chipText: "#4A4E66",
	placeholder: "#9A9DB0",
	subtle: "#8A8EA3",
	onInkMuted: "#B7B9D6",
	onInkText: "#D6D7EA",
	tabIdle: "#9EA1C4",
	switchOff: "#D4D6E2",
	danger: "#C62828",
	dangerSoft: "#FDECEC",
	dangerBorder: "#F2C4C4",
	dangerPressed: "#9B1F1F",
	warning: "#B26A00",
	warningSoft: "#FFF3DC",
	success: "#1B7F4F",
	successSoft: "#E6F4EC",
	neutral: "#6B7085",
	neutralSoft: "#F1F1F6",
	brandMagenta: "#E1107C",
	brandViolet: "#4F52CA",
	brandOrange: "#F3A21E",
	backdrop: "rgba(20,18,58,0.55)",
	onInkWarn: "#F6C257",
	onInkGood: "#6EE0A8",
	onInkBad: "#FFB4AE",
	onInkFaint: "rgba(255,255,255,0.14)",
	onInkChip: "rgba(255,255,255,0.10)",
} as const

export type GradientKind = "brand" | "safe"

/**
 * The logo gradient. "brand" runs violet, magenta, amber and is for thin things (progress, active pills, buttons).
 * "safe" stops at magenta so white text stays readable on it. Amber never sits behind white text.
 */
export const gradients: Record<GradientKind, { colors: string[]; locations: number[]; diagonal: boolean }> = {
	brand: { colors: [colors.brandViolet, colors.brandMagenta, colors.brandOrange], locations: [0, 0.58, 1], diagonal: false },
	safe: { colors: [colors.brandViolet, "#B8108F", colors.brandMagenta], locations: [0, 0.55, 1], diagonal: true },
}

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

export const radius = { card: 20, hero: 24, sheet: 28, input: 14, button: 14, chip: 18, pill: 999 } as const

export const SCREEN_PADDING = 20
/** Every tab page's header is this tall, so the shell can keep one fixed header area and cross-fade the headers inside it. */
export const TAB_HEADER_HEIGHT = 64
/** The logo strip above the tab headers. It belongs to the shell, so it never moves or fades between pages. */
export const TAB_LOGO_HEIGHT = 48
/** The soft fade under a fixed header. Pages leave this much room under the header, so at rest nothing sits in the fade and it only shows on content that has scrolled up into it. */
export const TOP_FADE_HEIGHT = 16
/** Content stays readable on tablets and in landscape. */
export const MAX_WIDTH = 720

export type Tone = "danger" | "warning" | "success" | "neutral" | "muted" | "accent"

export const tones: Record<Tone, { fg: string; bg: string }> = {
	danger: { fg: colors.danger, bg: colors.dangerSoft },
	warning: { fg: colors.warning, bg: colors.warningSoft },
	success: { fg: colors.success, bg: colors.successSoft },
	neutral: { fg: colors.neutral, bg: colors.neutralSoft },
	muted: { fg: colors.subtle, bg: colors.neutralSoft },
	accent: { fg: colors.accent, bg: colors.accentSoft },
}

/** The share bar on the dark expenses card; the first slice is the biggest category. */
export const SHARE_BAR = ["#FFFFFF", "#8F92E0", "#5B5FE0", "#3E4196", "rgba(255,255,255,0.22)"] as const
