import { addDays, todayInput } from "@/core/utils/format"

export type PeriodKey = "all" | "today" | "this_week" | "this_month" | "last_month" | "six_months" | "this_year" | "custom"

export const PERIOD_OPTIONS: { value: PeriodKey; label: string }[] = [
	{ value: "all", label: "All time" },
	{ value: "today", label: "Today" },
	{ value: "this_week", label: "This week" },
	{ value: "this_month", label: "This month" },
	{ value: "last_month", label: "Last month" },
	{ value: "six_months", label: "6 months" },
	{ value: "this_year", label: "This year" },
	{ value: "custom", label: "Custom range" },
]

export interface PeriodRange {
	from_date?: string
	to_date?: string
}

/**
 * The dates of a period, as YYYY-MM-DD in the business's time zone (the server's clock). Weeks start on Monday, like the server's
 * weekly grouping. "custom" uses the given dates; "all" has no bounds.
 */
export function periodRange(period: PeriodKey, customFrom = "", customTo = ""): PeriodRange {
	const today = todayInput()
	const [year, month] = today.split("-").map(Number)
	const pad = (n: number) => String(n).padStart(2, "0")
	switch (period) {
		case "today":
			return { from_date: today, to_date: today }
		case "this_week": {
			const [y, m, d] = today.split("-").map(Number)
			const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7
			return { from_date: addDays(today, -weekday), to_date: today }
		}
		case "this_month":
			return { from_date: `${year}-${pad(month)}-01`, to_date: today }
		case "last_month": {
			const first = new Date(Date.UTC(year, month - 2, 1))
			const last = new Date(Date.UTC(year, month - 1, 0))
			return { from_date: first.toISOString().slice(0, 10), to_date: last.toISOString().slice(0, 10) }
		}
		case "six_months": {
			const first = new Date(Date.UTC(year, month - 6, 1))
			return { from_date: first.toISOString().slice(0, 10), to_date: today }
		}
		case "this_year":
			return { from_date: `${year}-01-01`, to_date: today }
		case "custom":
			return { from_date: customFrom || undefined, to_date: customTo || undefined }
		default:
			return {}
	}
}

export function periodLabel(period: PeriodKey, range: PeriodRange): string {
	if (period === "custom") {
		if (range.from_date && range.to_date) return `${range.from_date} – ${range.to_date}`
		if (range.from_date) return `From ${range.from_date}`
		if (range.to_date) return `Until ${range.to_date}`
		return "All time"
	}
	return PERIOD_OPTIONS.find((option) => option.value === period)?.label ?? "All time"
}
