import type { Currency } from "@/core/types/api-types"
import type { Customer } from "@/core/types/customer-types"
import type { Payment } from "@/core/types/payment-types"
import type { Vehicle } from "@/core/types/vehicle-types"

export type InvoiceStatus = "unpaid" | "partial" | "paid" | "cancelled" | "closed"

export interface InvoiceItem {
	id: number
	invoice_id: number
	description: string
	quantity: number
	unit_price: number
	discount_percent: number
	tax_percent: number
	/** Taxable value: quantity x unit price, less the discount. */
	amount: number
}

export interface InvoiceDeduction {
	id: number
	invoice_id: number
	description: string
	amount: number
}

export interface Invoice {
	id: number
	invoice_number: string
	customer_id: number
	customer: Customer
	/** Null on invoices created before vehicles existed. */
	vehicle_id: number | null
	vehicle: Vehicle | null
	currency: Currency
	issue_date: string
	/** Null when none was agreed with the customer: it then reads "Invoice on due". */
	due_date: string | null
	period_from: string | null
	period_to: string | null
	ref_number: string
	attention: string
	project_name: string
	payment_terms: string
	subtotal: number
	tax_total: number
	/** Sum of the deductions; total = subtotal + tax_total - deduction_total. */
	deduction_total: number
	total: number
	paid_amount: number
	status: InvoiceStatus
	notes: string
	cancelled_at: string | null
	cancel_reason: string
	closed_at: string | null
	close_note: string
	written_off: number
	items: InvoiceItem[] | null
	deductions: InvoiceDeduction[] | null
	payments: Payment[] | null
	is_overdue: boolean
	created_at: string
}

export interface InvoiceItemPayload {
	description: string
	quantity: number
	unit_price: number
	discount_percent: number
	tax_percent: number
}

export interface InvoicePayload {
	customer_id: number
	/** 0 keeps the saved vehicle when editing an older invoice that has none. */
	vehicle_id: number
	currency: Currency
	issue_date: string
	/** Empty when there is no due date. */
	due_date: string
	period_from: string
	period_to: string
	ref_number: string
	attention: string
	project_name: string
	payment_terms: string
	notes: string
	items: InvoiceItemPayload[]
	deductions: { description: string; amount: number }[]
}

export interface InvoiceListParams {
	page?: number
	limit?: number
	search?: string
	status?: string
	currency?: string
	customer_id?: number
	from_date?: string
	to_date?: string
}
