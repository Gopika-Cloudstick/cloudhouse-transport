import { locale } from "@/core/locale"
import type { Invoice, InvoicePayload, InvoiceStatus } from "@/core/types/invoice-types"
import { daysUntil, formatDate, toDateInput, todayInput } from "@/core/utils/format"
import { invoiceBalance } from "@/core/utils/invoice-balance"
import { lineTotals, payableTotal, sumMoney } from "@/core/utils/invoice-calc"
import type { LineValues } from "@/core/utils/invoice-calc"
import { ALLOWED_VAT_PERCENTS, DEFAULT_VAT_PERCENT, normalizeVatPercent } from "@/core/utils/invoice-vat"

// The invoice form's state and checks, without any screen code. Same rules and messages as the web form
// (frontend/src/modules/invoices/components/InvoiceForm.tsx); the server checks everything again.

export interface LineState {
	description: string
	quantity: string
	unit_price: string
	discount_percent: string
	tax_percent: string
}

export interface DeductionState {
	description: string
	amount: string
}

export interface InvoiceFormState {
	issueDate: string
	/** Empty when no due date was agreed with the customer. */
	dueDate: string
	periodFrom: string
	periodTo: string
	refNumber: string
	attention: string
	projectName: string
	paymentTerms: string
	notes: string
	vatIncluded: boolean
	lines: LineState[]
	deductions: DeductionState[]
}

export function emptyLine(vatIncluded: boolean): LineState {
	return { description: "", quantity: "1", unit_price: "", discount_percent: "0", tax_percent: vatIncluded ? String(DEFAULT_VAT_PERCENT) : "0" }
}

/** A new invoice starts with the business's default payment terms; an existing one keeps its own. */
export function initialFormState(invoice: Invoice | undefined, vatIncluded: boolean, defaultPaymentTerms = ""): InvoiceFormState {
	return {
		issueDate: invoice ? toDateInput(invoice.issue_date) : todayInput(),
		dueDate: invoice?.due_date ? toDateInput(invoice.due_date) : "",
		periodFrom: invoice?.period_from ? toDateInput(invoice.period_from) : "",
		periodTo: invoice?.period_to ? toDateInput(invoice.period_to) : "",
		refNumber: invoice?.ref_number ?? "",
		attention: invoice?.attention ?? "",
		projectName: invoice?.project_name ?? "",
		paymentTerms: invoice ? (invoice.payment_terms ?? "") : defaultPaymentTerms,
		notes: invoice?.notes ?? "",
		vatIncluded,
		lines: invoice?.items?.length
			? invoice.items.map((item) => ({
					description: item.description,
					quantity: String(item.quantity),
					unit_price: String(item.unit_price),
					discount_percent: String(item.discount_percent ?? 0),
					tax_percent: String(normalizeVatPercent(item.tax_percent)),
				}))
			: [emptyLine(vatIncluded)],
		deductions: (invoice?.deductions ?? []).map((item) => ({ description: item.description, amount: String(item.amount) })),
	}
}

export function lineValues(line: LineState, vatIncluded: boolean): LineValues {
	return {
		quantity: Number(line.quantity) || 0,
		unit_price: Number(line.unit_price) || 0,
		discount_percent: Number(line.discount_percent) || 0,
		tax_percent: vatIncluded ? normalizeVatPercent(line.tax_percent) : 0,
	}
}

/** Switching VAT on gives every line the default rate; switching it off sets them to 0%. */
export function withVat(state: InvoiceFormState, included: boolean): InvoiceFormState {
	if (included === state.vatIncluded) return state
	return { ...state, vatIncluded: included, lines: state.lines.map((line) => ({ ...line, tax_percent: included ? String(DEFAULT_VAT_PERCENT) : "0" })) }
}

/** The end date follows when the start date moves past it. */
export function withIssueDate(state: InvoiceFormState, next: string): InvoiceFormState {
	return { ...state, issueDate: next, dueDate: state.dueDate && state.dueDate < next ? next : state.dueDate }
}

export function withPeriodFrom(state: InvoiceFormState, next: string): InvoiceFormState {
	return { ...state, periodFrom: next, periodTo: state.periodTo && state.periodTo < next ? next : state.periodTo }
}

export function formTotals(state: InvoiceFormState) {
	const sums = lineTotals(state.lines.map((line) => lineValues(line, state.vatIncluded)))
	const deductions = sumMoney(state.deductions.map((item) => (Number(item.amount) > 0 ? Number(item.amount) : 0)))
	return { taxable: sums.taxable, vat: sums.vat, beforeDeductions: sums.total, deductions, total: payableTotal(sums.total, deductions) }
}

/** The server keeps 2 decimals, so more would make the saved invoice differ from what was typed (decision D10). */
export function hasExtraDecimals(value: string): boolean {
	return /\.\d{2}\d*[1-9]/.test(value)
}

export type ProblemArea = "dates" | "period" | "items" | "deductions" | "total"

export interface FormProblem {
	message: string
	area: ProblemArea
}

export function checkInvoiceForm(state: InvoiceFormState): FormProblem[] {
	const problems: FormProblem[] = []
	const add = (area: ProblemArea, message: string) => problems.push({ area, message })
	const { issueDate, dueDate, periodFrom, periodTo, lines, deductions, vatIncluded } = state
	const items = lines.filter((line) => line.description.trim() !== "")
	const totals = formTotals(state)
	if (issueDate === "") add("dates", "Invoice date is required")
	if (dueDate !== "" && issueDate !== "" && dueDate < issueDate) add("dates", "Due date cannot be before the issue date")
	if ((periodFrom === "") !== (periodTo === "")) add("period", "Enter both the start and the end of the invoice period")
	else if (periodFrom && periodTo < periodFrom) add("period", "The invoice period cannot end before it starts")
	lines.forEach((line, position) => {
		if (line.description.trim() === "" && line.unit_price !== "") add("items", `Item ${position + 1} has a price but no description`)
	})
	if (items.length === 0) add("items", "Add at least one line with a description")
	if (items.some((line) => !(Number(line.quantity) > 0) || line.unit_price.trim() === "" || Number.isNaN(Number(line.unit_price)))) add("items", "Every line needs a quantity above 0 and a unit price")
	if (items.some((line) => Number.isNaN(Number(line.discount_percent)) || Number(line.discount_percent) < 0 || Number(line.discount_percent) > 100)) add("items", "Discount must be between 0 and 100 percent")
	if (items.some((line) => [line.quantity, line.unit_price, line.discount_percent].some(hasExtraDecimals))) add("items", "Quantity, unit price and discount can have at most 2 decimal places")
	if (vatIncluded && items.some((line) => !ALLOWED_VAT_PERCENTS.some((rate) => rate === Number(line.tax_percent)))) add("items", "VAT rate must be 5% or 0%")
	if (deductions.some((item) => item.description.trim() === "" || item.amount.trim() === "")) add("deductions", "Every deduction needs a description and an amount")
	else if (deductions.some((item) => !(Number(item.amount) > 0))) add("deductions", "A deduction amount must be greater than 0")
	else if (deductions.some((item) => hasExtraDecimals(item.amount))) add("deductions", "A deduction amount can have at most 2 decimal places")
	else if (deductions.length > 0 && totals.deductions >= totals.beforeDeductions) add("deductions", "Deductions must be less than the invoice total")
	if (items.length > 0 && totals.total < 0) add("total", "The invoice total cannot be negative")
	else if (items.length > 0 && totals.beforeDeductions <= 0) add("total", "The invoice total must be greater than 0")
	return problems
}

export function toInvoicePayload(state: InvoiceFormState, customerId: number, vehicleId: number): InvoicePayload {
	return {
		customer_id: customerId,
		vehicle_id: vehicleId,
		currency: locale().currency,
		issue_date: state.issueDate,
		due_date: state.dueDate,
		period_from: state.periodFrom,
		period_to: state.periodTo,
		ref_number: state.refNumber.trim(),
		attention: state.attention.trim(),
		project_name: state.projectName.trim(),
		payment_terms: state.paymentTerms.trim(),
		notes: state.notes,
		deductions: state.deductions.map((item) => ({ description: item.description.trim(), amount: Number(item.amount) })),
		items: state.lines
			.filter((line) => line.description.trim() !== "")
			.map((line) => ({ description: line.description.trim(), ...lineValues(line, state.vatIncluded) })),
	}
}

// ---- actions and labels -------------------------------------------------------------------------------------------

const STATUS_LABELS: Record<InvoiceStatus, string> = { unpaid: "Unpaid", partial: "Partially paid", paid: "Paid", cancelled: "Cancelled", closed: "Closed" }

export function statusLabel(status: InvoiceStatus, isOverdue: boolean): string {
	if (isOverdue) return status === "partial" ? "Overdue · partial" : "Overdue"
	return STATUS_LABELS[status] ?? status
}

export const STATUS_FILTERS = [
	{ value: "", label: "All" },
	{ value: "unpaid", label: "Unpaid" },
	{ value: "partial", label: "Partially paid" },
	{ value: "overdue", label: "Overdue" },
	{ value: "paid", label: "Paid" },
	{ value: "cancelled", label: "Cancelled" },
	{ value: "closed", label: "Closed" },
]

export interface InvoiceRights {
	edit: boolean
	manage: boolean
	remove: boolean
	pay: boolean
}

/** What can be done with an invoice in its current state by this user. Same rules as the web table and detail page. */
export function invoiceActions(invoice: Pick<Invoice, "status" | "total" | "paid_amount">, rights: InvoiceRights) {
	const locked = invoice.status === "cancelled" || invoice.status === "closed"
	const hasBalance = invoiceBalance(invoice) > 0
	return {
		edit: rights.edit && invoice.status === "unpaid",
		pay: rights.pay && hasBalance,
		viewPayments: invoice.status === "partial" || invoice.status === "paid",
		close: rights.manage && hasBalance && invoice.paid_amount > 0,
		cancel: rights.manage && !locked,
		reopen: rights.manage && locked,
		share: invoice.status !== "cancelled",
		remove: rights.remove,
	}
}

/** Shown and printed wherever a due date would be, when none was agreed with the customer. */
export const INVOICE_ON_DUE = "Invoice on due"

/** "Due 31 Dec 2026", or "Invoice on due" without a due date. */
export function dueLabel(invoice: Pick<Invoice, "due_date">): string {
	return invoice.due_date ? `Due ${formatDate(invoice.due_date)}` : INVOICE_ON_DUE
}

export function dueNote(invoice: Pick<Invoice, "status" | "due_date">): { text: string; bad: boolean } {
	if (invoice.status === "cancelled") return { text: "Cancelled", bad: false }
	if (invoice.status === "closed") return { text: "Closed", bad: false }
	if (invoice.status === "paid") return { text: "Settled", bad: false }
	if (!invoice.due_date) return { text: INVOICE_ON_DUE, bad: false }
	const days = daysUntil(invoice.due_date)
	if (days < 0) return { text: `${-days} day${days === -1 ? "" : "s"} overdue`, bad: true }
	if (days === 0) return { text: "Due today", bad: false }
	return { text: `Due in ${days} day${days === 1 ? "" : "s"}`, bad: false }
}

export function deleteInvoiceMessage(invoice: Pick<Invoice, "invoice_number" | "paid_amount">): string {
	return `Delete invoice ${invoice.invoice_number}? This cannot be undone.${invoice.paid_amount > 0 ? " Its recorded payments will be deleted too." : ""}`
}
