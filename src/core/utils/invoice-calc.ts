import { locale } from "@/core/locale"
import { toDateInput } from "@/core/utils/format"

// Exact money arithmetic, matching backend/controllers/invoice.go (shopspring/decimal, rounded half away from zero).
// The web form uses floating-point numbers and is sometimes 0.01 away from the saved invoice; this is deliberately
// different (decision D11 in MOBILE_IMPLEMENTATION_PLAN.md). Every input has at most 2 decimals (decision D10).

/** A value with up to 2 decimals as a whole number of hundredths: 19.99 -> 1999n. */
function hundredths(value: number): bigint {
	return BigInt(Math.round((Number(value) || 0) * 100))
}

/** Division rounded to the nearest whole number, halves away from zero. The divisor is always positive. */
function divideRound(value: bigint, divisor: bigint): bigint {
	const negative = value < 0n
	const size = negative ? -value : value
	const result = (size * 2n + divisor) / (divisor * 2n)
	return negative ? -result : result
}

const toNumber = (cents: bigint): number => Number(cents) / 100

/** Rounds to 2 decimals, half away from zero, so negative (deduction) lines round like the server does. */
export function round2(value: number): number {
	const sign = value < 0 ? -1 : 1
	return (sign * Math.round((Math.abs(value) + Number.EPSILON) * 100)) / 100
}

export interface LineValues {
	quantity: number
	unit_price: number
	discount_percent: number
	tax_percent: number
}

function taxableCents(line: LineValues): bigint {
	return divideRound(hundredths(line.quantity) * hundredths(line.unit_price) * (10000n - hundredths(line.discount_percent)), 1000000n)
}

function vatCents(taxable: bigint, taxPercent: number): bigint {
	return divideRound(taxable * hundredths(taxPercent), 10000n)
}

/** Taxable value of a line: quantity x unit price, less the discount. */
export function lineTaxable(line: LineValues): number {
	return toNumber(taxableCents(line))
}

export function lineVat(taxable: number, taxPercent: number): number {
	return toNumber(vatCents(hundredths(taxable), taxPercent))
}

/** Amount payable: taxable value + VAT, less the deductions. */
export function payableTotal(total: number, deductions: number): number {
	return toNumber(hundredths(total) - hundredths(deductions))
}

export function sumMoney(values: number[]): number {
	return toNumber(values.reduce((sum, value) => sum + hundredths(value), 0n))
}

export function lineTotals(lines: LineValues[]) {
	let taxable = 0n
	let vat = 0n
	lines.forEach((line) => {
		const amount = taxableCents(line)
		taxable += amount
		vat += vatCents(amount, line.tax_percent)
	})
	return { taxable: toNumber(taxable), vat: toNumber(vat), total: toNumber(taxable + vat) }
}

/** Date as printed on the invoice: 04-08-2026. */
export function formatInvoiceDate(value: string | null | undefined): string {
	if (!value) return ""
	const [year, month, day] = toDateInput(value).split("-")
	return `${day}-${month}-${year}`
}

/** A plain number for a table cell: 720, 17280.5 (no trailing zeros, no grouping). */
export function formatNumber(value: number): string {
	return String(round2(Number(value) || 0))
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"]
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]
const SCALES = ["", "Thousand", "Million", "Billion"]

function belowThousand(n: number): string {
	const parts: string[] = []
	if (n >= 100) {
		parts.push(ONES[Math.floor(n / 100)] + " Hundred")
		n %= 100
	}
	if (n >= 20) {
		parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : ""))
	} else if (n > 0) {
		parts.push(ONES[n])
	}
	return parts.join(" ")
}

function wholeToWords(n: number): string {
	if (n === 0) return "Zero"
	const parts: string[] = []
	let scale = 0
	while (n > 0) {
		const chunk = n % 1000
		if (chunk) parts.unshift(belowThousand(chunk) + (SCALES[scale] ? " " + SCALES[scale] : ""))
		n = Math.floor(n / 1000)
		scale += 1
	}
	return parts.join(" ")
}

/**
 * "AED Six Thousand Eight Hundred Four Only", with the minor unit when present ("... and Fifty Fils Only"), in the
 * business's currency.
 */
export function amountInWords(amount: number): string {
	const { currency, minorName } = locale()
	const value = Math.abs(round2(amount))
	const whole = Math.floor(value)
	const minor = Math.round((value - whole) * 100)
	let text = currency + " " + wholeToWords(whole)
	if (minor > 0) text += " and " + wholeToWords(minor) + (minorName ? " " + minorName : "")
	return (amount < 0 ? "Minus " : "") + text + " Only"
}
