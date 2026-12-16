import { colors } from "@/theme/theme"

const MODE_COLORS: Record<string, string> = { "Bank Transfer": colors.ink, Cash: colors.brandViolet, Card: colors.brandMagenta, UPI: colors.brandOrange }

export function modeColor(mode: string): string {
	return MODE_COLORS[mode] ?? colors.switchOff
}

const CATEGORY_COLORS = [colors.ink, colors.brandViolet, colors.brandMagenta, colors.brandOrange, colors.success, colors.subtle]

export const CATEGORY_SLICES = CATEGORY_COLORS.length

export function categoryColor(index: number): string {
	return CATEGORY_COLORS[index % CATEGORY_COLORS.length]
}
