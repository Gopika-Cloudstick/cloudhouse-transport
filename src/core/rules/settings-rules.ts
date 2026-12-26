import { todayInput } from "@/core/utils/format"

export const DIGIT_OPTIONS = [3, 4, 5, 6, 7, 8]

/** How the next invoice number will look. The year is the year in the business's time zone, like the server's. */
export function previewNumber(prefix: string, includeYear: boolean, digits: number, next: number): string {
	const parts: string[] = []
	if (prefix.trim()) parts.push(prefix.trim().toUpperCase())
	if (includeYear) parts.push(todayInput().slice(0, 4))
	parts.push(String(Math.max(next || 0, 0)).padStart(digits, "0"))
	return parts.join("-")
}

export function nextNumberError(value: string): string {
	if (value.trim() === "") return "Next invoice number is required"
	return /^\d+$/.test(value.trim()) && Number(value) >= 1 ? "" : "Next invoice number must be a whole number, 1 or more"
}
