import type { BrandingDraft, BrandingPreview } from "../kit/components/BrandingStep"
import { classicLayout, parseHeaderLayout, serializeHeaderLayout } from "../kit/common/headerLayout"
import { resolveBrandColors } from "../kit/common/appTheme"
import type { Brand } from "../api/types"

/* CloudHouse Transport's side of the shared Branding step (the kit's BrandingStep, as POS uses it through its
 * pos/branding.ts): Transport's colours and fonts, the app screens the preview draws, and how a business's saved brand
 * reads as the step's draft and back. The brand is used by the mobile app (logo in the top bar, primary colour as the
 * accent) and by the invoice letterhead (header arrangement, colours, font and text size). */

/** The app's own accent (the first stop of its brand gradient); a draft left on it with no other colour set keeps the
 * app's default colours. */
export const TRANSPORT_DEFAULT_COLOR = "#4f52ca"

/** The fonts a business can choose for its invoices: Arimo is embedded in every invoice PDF, system and serif are on
 * every device. The same keys as the server's allow-list (backend controllers/platform_brand.go). */
export const TRANSPORT_FONTS: Record<string, string> = {
	arimo: 'Arimo, Arial, Helvetica, sans-serif',
	system: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
	serif: 'Georgia, "Times New Roman", serif',
}
const DEFAULT_FONT = "arimo"
const FONT_SCALES = ["compact", "default", "comfortable"]
const LOGO_DISPLAYS = ["transparent", "light-pad", "dark-pad"]
const HEX = /^#[0-9a-f]{6}$/i

/** The Transport app as the Branding preview draws it: its tabs, its new-invoice button and an invoice. */
export const TRANSPORT_BRANDING_PREVIEW: BrandingPreview = {
	navGroup: "App",
	nav: [
		{ label: "Home", icon: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
		{ label: "Customers", icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87" },
		{ label: "Invoices", icon: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8" },
		{ label: "Expenses", icon: "M3 7h18v10H3zM7 12h.01M17 12h.01" },
	],
	navButton: "+ New invoice",
	pageTitle: "Invoice INV-2026-00418",
	pageLine: "3 trips · AED 4,850.00 · VAT 5% included",
	swatches: ["#4f52ca", "#e1107c", "#f3a21e", "#0f766e", "#1d4ed8", "#be123c", "#4d7c0f", "#334155", "#14123a"],
	secondaryAuto: "Auto · dark shade of primary",
	fonts: TRANSPORT_FONTS,
	defaultFont: DEFAULT_FONT,
}

/** A business's saved brand as the Branding step's draft (no brand: the default look). */
export function draftFromBrand(brand: Partial<Brand> | null | undefined): BrandingDraft {
	const b = brand ?? {}
	return {
		color: HEX.test(b.color ?? "") ? (b.color as string) : TRANSPORT_DEFAULT_COLOR,
		secondaryColor: b.secondary_color ?? "",
		navTextColor: b.nav_text_color ?? "",
		onBrandTextColor: b.on_brand_text_color ?? "",
		logoDisplay: b.logo_display && LOGO_DISPLAYS.includes(b.logo_display) ? b.logo_display : "transparent",
		logoAvatar: b.logo_avatar === true,
		fontFamily: b.font_family && TRANSPORT_FONTS[b.font_family] ? b.font_family : DEFAULT_FONT,
		fontScale: b.font_scale && FONT_SCALES.includes(b.font_scale) ? b.font_scale : "default",
		layout: parseHeaderLayout(b.header_layout) ?? classicLayout(),
		shortName: b.short_name ?? "",
		tagline: b.tagline ?? "",
		logoFile: null,
		logoPreview: null,
		removeLogo: false,
	}
}

/** Whether a draft's colours are the app's own: the default primary and nothing else chosen. */
export function defaultColours(d: BrandingDraft): boolean {
	return d.color.toLowerCase() === TRANSPORT_DEFAULT_COLOR && !d.secondaryColor && !d.navTextColor && !d.onBrandTextColor
}

/** The brand a draft saves. `layout` is the stored header arrangement ("" keeps the classic one). The resolved colours
 * are what the preview shows, so the app and the invoices draw the same colours; with the default colours none are
 * stored and the app keeps its own. */
export function brandFromDraft(d: BrandingDraft, layout: string = serializeHeaderLayout(d.layout)): Brand {
	const own = defaultColours(d)
	const rc = resolveBrandColors({ primary: d.color, secondary: d.secondaryColor, navText: d.navTextColor, onBrandText: d.onBrandTextColor })
	return {
		color: own ? "" : d.color.toLowerCase(),
		secondary_color: own ? "" : d.secondaryColor,
		nav_text_color: own ? "" : d.navTextColor,
		on_brand_text_color: own ? "" : d.onBrandTextColor,
		logo_display: d.logoDisplay,
		logo_avatar: d.logoAvatar === true,
		font_family: d.fontFamily,
		font_scale: d.fontScale,
		header_layout: layout,
		short_name: d.shortName.trim(),
		tagline: d.tagline.trim(),
		resolved: own
			? { brand: "", nav: "", nav2: "", nav_fg: "", on_brand: "", nav_ink: "" }
			: { brand: rc.brand, nav: rc.nav, nav2: rc.nav2, nav_fg: rc.navFg, on_brand: rc.onBrand, nav_ink: rc.navInk },
	}
}
