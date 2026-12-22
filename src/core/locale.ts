import type { SessionBusiness } from "@/core/types/auth-types"

/**
 * The signed-in business's currency, time zone and invoice wording, from the session. Every amount, date and "today"
 * in the app reads it, the way the server reads the business's locale. Until a session is known (and in tests) it is
 * the defaults the first business has always used: AED in Dubai.
 */
export interface Locale {
	currency: string
	symbol: string
	majorName: string
	minorName: string
	decimals: number
	timezone: string
	taxLabel: string
	taxIdLabel: string
}

export const DEFAULT_LOCALE: Locale = {
	currency: "AED",
	symbol: "AED",
	majorName: "Dirhams",
	minorName: "Fils",
	decimals: 2,
	timezone: "Asia/Dubai",
	taxLabel: "VAT",
	taxIdLabel: "TRN",
}

let current: Locale = DEFAULT_LOCALE

export function locale(): Locale {
	return current
}

/** Sets the locale from the session's business; a missing business (an old saved session) keeps the defaults. */
export function setLocale(business: SessionBusiness | null | undefined): void {
	if (!business) {
		current = DEFAULT_LOCALE
		return
	}
	current = {
		currency: business.currency || DEFAULT_LOCALE.currency,
		symbol: business.currency || DEFAULT_LOCALE.symbol,
		majorName: business.currency_major_name || business.currency || DEFAULT_LOCALE.majorName,
		minorName: business.currency_minor_name || "",
		decimals: business.currency_decimals ?? 2,
		timezone: business.timezone || DEFAULT_LOCALE.timezone,
		taxLabel: business.tax_label || DEFAULT_LOCALE.taxLabel,
		taxIdLabel: business.tax_id_label || DEFAULT_LOCALE.taxIdLabel,
	}
}

export function resetLocale(): void {
	current = DEFAULT_LOCALE
}

// Fixed offsets for the zones the Gulf businesses use, for a phone whose JavaScript engine has no time zone data.
// None of them has daylight saving time.
const FALLBACK_OFFSET_MINUTES: Record<string, number> = {
	"Asia/Dubai": 240,
	"Asia/Muscat": 240,
	"Asia/Riyadh": 180,
	"Asia/Qatar": 180,
	"Asia/Bahrain": 180,
	"Asia/Kuwait": 180,
	"Asia/Kolkata": 330,
	"Asia/Karachi": 300,
	UTC: 0,
	"Etc/UTC": 0,
}

const formatters = new Map<string, Intl.DateTimeFormat | null>()

function formatterFor(timezone: string): Intl.DateTimeFormat | null {
	if (!formatters.has(timezone)) {
		try {
			formatters.set(
				timezone,
				new Intl.DateTimeFormat("en-US", { timeZone: timezone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }),
			)
		} catch {
			formatters.set(timezone, null)
		}
	}
	return formatters.get(timezone) ?? null
}

/** How far the time zone's clock is ahead of UTC at the given moment, in milliseconds. */
export function zoneOffsetMs(timezone: string, at: number): number {
	const formatter = formatterFor(timezone)
	if (formatter) {
		try {
			const parts: Record<string, number> = {}
			for (const part of formatter.formatToParts(new Date(at))) {
				if (part.type !== "literal") parts[part.type] = Number(part.value)
			}
			const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second)
			if (!Number.isNaN(wall)) return wall - Math.floor(at / 1000) * 1000
		} catch {
			// fall through to the fixed offsets
		}
	}
	return (FALLBACK_OFFSET_MINUTES[timezone] ?? FALLBACK_OFFSET_MINUTES["Asia/Dubai"]) * 60 * 1000
}

/** The moment shifted so its UTC fields read as the business's wall clock. */
export function businessClock(at: number = Date.now()): Date {
	return new Date(at + zoneOffsetMs(current.timezone, at))
}
