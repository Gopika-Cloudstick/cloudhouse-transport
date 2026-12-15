import type { Currency } from "@/core/types/api-types"

// Dubai is UTC+4 all year. A fixed offset and hand-written formats give the same text on every phone, whatever its
// language, region or time zone.
const DUBAI_OFFSET_MS = 4 * 60 * 60 * 1000
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const DAY_MS = 86400000

const pad = (value: number) => String(value).padStart(2, "0")

/** 1234.5 -> "1,234.50" */
export function formatAmount(amount: number): string {
	const value = Number(amount) || 0
	const [whole, decimals] = (Math.round((Math.abs(value) + Number.EPSILON) * 100) / 100).toFixed(2).split(".")
	const text = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "." + decimals
	return value < 0 && Number(whole + "." + decimals) !== 0 ? "-" + text : text
}

export function formatMoney(amount: number, _currency?: Currency): string {
	return "AED " + formatAmount(amount)
}

/** 1250 -> "1.3K", 2000000 -> "2M"; used on chart axes and in the centre of donuts. */
export function formatCompact(amount: number, _currency?: Currency): string {
	const value = Number(amount) || 0
	const size = Math.abs(value)
	const units: [number, string][] = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"], [1, ""]]
	for (let index = 0; index < units.length; index += 1) {
		const [unit, suffix] = units[index]
		if (size < unit && unit !== 1) continue
		const rounded = Math.round((size / unit) * 10) / 10
		// 999,950 rounds up to the next unit: "1M", not "1000K"
		if (rounded >= 1000 && index > 0) return "AED " + (value < 0 ? "-" : "") + "1" + units[index - 1][1]
		return "AED " + (value < 0 ? "-" : "") + String(rounded) + suffix
	}
	return "AED 0"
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

/** A moment in time ("created at"), shown on the Dubai clock: "15 Dec 2026, 18:40". */
export function formatDateTime(value: string): string {
	const time = new Date(value).getTime()
	if (Number.isNaN(time)) return ""
	const date = new Date(time + DUBAI_OFFSET_MS)
	return `${pad(date.getUTCDate())} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}, ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
}

/** "2026-12" -> "Dec" */
export function monthLabel(month: string): string {
	return MONTHS[Number(month.slice(5, 7)) - 1] ?? month
}

/** Today's date (YYYY-MM-DD) in Dubai time, the same clock the server uses for "future payment" and "overdue". */
export function todayInput(): string {
	return new Date(Date.now() + DUBAI_OFFSET_MS).toISOString().slice(0, 10)
}

export function dubaiHour(): number {
	return new Date(Date.now() + DUBAI_OFFSET_MS).getUTCHours()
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
