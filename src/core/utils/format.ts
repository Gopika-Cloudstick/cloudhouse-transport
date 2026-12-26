import { businessClock, locale } from "@/core/locale"
import type { Currency } from "@/core/types/api-types"

// Dates and "today" follow the business's time zone (see src/core/locale.ts), and the formats are written by hand, so
// every phone shows the same text whatever its language, region or own time zone.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const DAY_MS = 86400000

const pad = (value: number) => String(value).padStart(2, "0")

/** 1234.5 -> "1,234.50" (with the business currency's number of decimals) */
export function formatAmount(amount: number): string {
	const value = Number(amount) || 0
	const places = locale().decimals
	const factor = 10 ** places
	const [whole, decimals] = (Math.round((Math.abs(value) + Number.EPSILON) * factor) / factor).toFixed(places).split(".")
	const text = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (decimals ? "." + decimals : "")
	return value < 0 && Number(whole + "." + (decimals ?? "0")) !== 0 ? "-" + text : text
}

/** The business's currency code, shown before amounts and in field labels: "AED". */
export function currencyCode(currency?: Currency): string {
	return currency || locale().currency
}

/** "Amount (AED)" */
export function withCurrency(label: string, currency?: Currency): string {
	return `${label} (${currencyCode(currency)})`
}

export function formatMoney(amount: number, currency?: Currency): string {
	return currencyCode(currency) + " " + formatAmount(amount)
}

/** 1250 -> "1.3K", 2000000 -> "2M"; used on chart axes and in the centre of donuts. */
export function formatCompact(amount: number, currency?: Currency): string {
	const code = currencyCode(currency)
	const value = Number(amount) || 0
	const size = Math.abs(value)
	const units: [number, string][] = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"], [1, ""]]
	for (let index = 0; index < units.length; index += 1) {
		const [unit, suffix] = units[index]
		if (size < unit && unit !== 1) continue
		const rounded = Math.round((size / unit) * 10) / 10
		// 999,950 rounds up to the next unit: "1M", not "1000K"
		if (rounded >= 1000 && index > 0) return code + " " + (value < 0 ? "-" : "") + "1" + units[index - 1][1]
		return code + " " + (value < 0 ? "-" : "") + String(rounded) + suffix
	}
	return code + " 0"
}

export function toDateInput(value: string): string {
	return value.slice(0, 10)
}

/** "2026-12-15T00:00:00Z" -> "15 Dec 2026". The date part is used as it is, never moved to another time zone. */
export function formatDate(value: string): string {
	const [year, month, day] = toDateInput(value).split("-").map(Number)
	if (!year || !month || !day) return ""
	return `${pad(day)} ${MONTHS[month - 1]} ${year}`
}

/** A moment in time ("created at"), shown on the business's clock: "15 Dec 2026, 18:40". */
export function formatDateTime(value: string): string {
	const time = new Date(value).getTime()
	if (Number.isNaN(time)) return ""
	const date = businessClock(time)
	return `${pad(date.getUTCDate())} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}, ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
}

/** "2026-12" -> "Dec" */
export function monthLabel(month: string): string {
	return MONTHS[Number(month.slice(5, 7)) - 1] ?? month
}

/** Today's date (YYYY-MM-DD) in the business's time zone, the same clock the server uses for "future payment" and "overdue". */
export function todayInput(): string {
	return businessClock().toISOString().slice(0, 10)
}

/** The hour (0-23) on the business's clock. */
export function businessHour(): number {
	return businessClock().getUTCHours()
}

export function addDays(value: string, days: number): string {
	const [year, month, day] = value.split("-").map(Number)
	return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

export function daysUntil(value: string): number {
	const [year, month, day] = toDateInput(value).split("-").map(Number)
	const [todayYear, todayMonth, todayDay] = todayInput().split("-").map(Number)
	return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(todayYear, todayMonth - 1, todayDay)) / DAY_MS)
}

/** The customer's own name to print under the company name; empty when there is no company or both are the same text. */
export function customerPersonName(customer: { company?: string; name: string }): string {
	const company = (customer.company ?? "").trim()
	const name = (customer.name ?? "").trim()
	return company && name.toLowerCase() !== company.toLowerCase() ? name : ""
}

export function customerLabel(customer: { company?: string; name: string }): string {
	const company = (customer.company ?? "").trim()
	const name = (customer.name ?? "").trim()
	if (company && name && company.toLowerCase() !== name.toLowerCase()) return `${company} - ${name}`
	return company || name
}

export function plural(count: number, one: string, many = one + "s"): string {
	return `${count} ${count === 1 ? one : many}`
}
