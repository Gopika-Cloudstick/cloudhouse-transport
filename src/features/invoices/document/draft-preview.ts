import { locale } from "@/core/locale"
import { formTotals, lineValues } from "@/core/rules/invoice-rules"
import type { InvoiceFormState } from "@/core/rules/invoice-rules"
import type { Customer } from "@/core/types/customer-types"
import type { Invoice } from "@/core/types/invoice-types"
import type { Vehicle } from "@/core/types/vehicle-types"
import { lineTaxable } from "@/core/utils/invoice-calc"

interface Draft {
	invoice?: Invoice
	customer: Customer
	vehicle: Vehicle | null
	state: InvoiceFormState
}

let current: Invoice | null = null

/** Turns a form that is still being filled in into an invoice for the preview screen. A new one is numbered "AUTO". */
export function setDraftPreview(draft: Draft): void {
	current = toPreviewInvoice(draft)
}

export function getDraftPreview(): Invoice | null {
	return current
}

export function toPreviewInvoice({ invoice, customer, vehicle, state }: Draft): Invoice {
	const totals = formTotals(state)
	const lines = state.lines.filter((line) => line.description.trim() !== "" || line.unit_price !== "")
	return {
		id: invoice?.id ?? 0,
		invoice_number: invoice?.invoice_number ?? "AUTO",
		customer_id: customer.id,
		customer,
		vehicle_id: vehicle?.id ?? null,
		vehicle,
		currency: locale().currency,
		issue_date: state.issueDate,
		due_date: state.dueDate || null,
		period_from: state.periodFrom || null,
		period_to: state.periodTo || null,
		ref_number: state.refNumber.trim(),
		attention: state.attention.trim(),
		project_name: state.projectName.trim(),
		payment_terms: state.paymentTerms.trim(),
		notes: state.notes,
		subtotal: totals.taxable,
		tax_total: totals.vat,
		deduction_total: totals.deductions,
		total: totals.total,
		paid_amount: 0,
		status: "unpaid",
		cancelled_at: null,
		cancel_reason: "",
		closed_at: null,
		close_note: "",
		written_off: 0,
		is_overdue: false,
		created_at: "",
		payments: null,
		items: lines.map((line, index) => {
			const values = lineValues(line, state.vatIncluded)
			return { id: index + 1, invoice_id: 0, description: line.description.trim(), ...values, amount: lineTaxable(values) }
		}),
		deductions: state.deductions.map((item, index) => ({ id: index + 1, invoice_id: 0, description: item.description.trim(), amount: Number(item.amount) || 0 })),
	}
}
