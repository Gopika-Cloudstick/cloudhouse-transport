import { colors } from "@/theme/theme"

const MODE_COLORS: Record<string, string> = { "Bank Transfer": colors.accent, Cash: colors.ink, Card: colors.accentLight, UPI: colors.placeholder }

export function modeColor(mode: string): string {
	return MODE_COLORS[mode] ?? colors.switchOff
}

const CATEGORY_COLORS = [colors.accent, colors.ink, colors.chartBilled, colors.warning, colors.success, colors.onInkMuted]

export const CATEGORY_SLICES = CATEGORY_COLORS.length

export function categoryColor(index: number): string {
	return CATEGORY_COLORS[index % CATEGORY_COLORS.length]
}
