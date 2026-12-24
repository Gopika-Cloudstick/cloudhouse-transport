import { useSyncExternalStore } from "react"

import type { BusinessBrand } from "@/core/types/auth-types"
import { store } from "@/store/store"
import { colors } from "./theme"

/**
 * The accent the app draws with: its own (ink buttons, the violet-magenta-amber logo gradient) or, when CloudHouse has set
 * the business's brand in the Super Admin console, the brand's primary colour. The console stores the colours its preview
 * showed (`brand.resolved`), so the app uses those as they are and only mixes lighter and darker shades from them.
 */
export interface Accent {
	/** Primary buttons, the active choice, switches, focus rings. */
	accent: string
	accentPressed: string
	/** Soft fills behind the active choice and soft buttons. */
	accentSoft: string
	accentSoftPressed: string
	/** Text and icons on an accent fill. */
	onAccent: string
	/** The active-tab pill's flowing gradient: five stops that loop. */
	flow: readonly [string, string, string, string, string]
	/** The three colours that bleed into the dark hero cards. */
	glow: readonly [string, string, string]
	/** Whether this is a business's brand rather than the app's own look. */
	branded: boolean
}

export const DEFAULT_ACCENT: Accent = {
	accent: colors.accent,
	accentPressed: colors.accentPressed,
	accentSoft: colors.accentSoft,
	accentSoftPressed: colors.accentSoftPressed,
	onAccent: "#FFFFFF",
	flow: ["#4F52CA", "#E1107C", "#F3A21E", "#E1107C", "#4F52CA"],
	glow: ["#4F52CA", "#E1107C", "#F3A21E"],
	branded: false,
}

const HEX = /^#[0-9a-fA-F]{6}$/

/** `a` mixed with `b`, `amount` (0–1) of the way towards `b`. */
export function mix(a: string, b: string, amount: number): string {
	const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
	const out = [0, 1, 2].map((i) => Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * amount))
	return `#${out.map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase()
}

/** The accent for a business's brand; the app's own when it has none (or an incomplete one from an older server). */
export function accentFor(brand: BusinessBrand | null | undefined): Accent {
	const r = brand?.resolved
	if (!brand?.color || !r || ![r.brand, r.nav, r.nav2, r.on_brand].every((c) => HEX.test(c))) return DEFAULT_ACCENT
	return {
		accent: r.brand,
		accentPressed: mix(r.brand, "#000000", 0.18),
		accentSoft: mix(r.brand, "#FFFFFF", 0.9),
		accentSoftPressed: mix(r.brand, "#FFFFFF", 0.8),
		onAccent: r.on_brand,
		flow: [r.brand, r.nav2, mix(r.brand, "#FFFFFF", 0.35), r.nav2, r.brand],
		glow: [r.brand, mix(r.brand, "#FFFFFF", 0.3), r.nav2],
		branded: true,
	}
}

const brandNow = () => store.getState().auth.user?.business?.brand ?? null

/** The signed-in business's brand, if CloudHouse has set one. Read from the app's one store directly, so the shared
 * controls that use it work wherever they are drawn. */
export function useBrand(): BusinessBrand | null {
	return useSyncExternalStore(store.subscribe, brandNow, brandNow)
}

/** The accent to draw with now (see Accent). */
export function useAccent(): Accent {
	return accentFor(useBrand())
}

/** The logo's shape chosen in the console's header arrangement: "wide" for a banner logo, else "square". */
export function logoShape(brand: BusinessBrand | null | undefined): "square" | "wide" {
	try {
		return brand?.header_layout && (JSON.parse(brand.header_layout) as { logoShape?: unknown }).logoShape === "wide" ? "wide" : "square"
	} catch {
		return "square"
	}
}

/** The backing drawn behind the logo (the console's Logo › Backing): none, a white pad or a dark pad. */
export function logoBacking(brand: BusinessBrand | null | undefined): string | null {
	return brand?.logo_display === "light-pad" ? "#FFFFFF" : brand?.logo_display === "dark-pad" ? "rgba(0,0,0,0.72)" : null
}
