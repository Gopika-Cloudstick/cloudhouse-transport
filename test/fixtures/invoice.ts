import type { Customer } from "@/core/types/customer-types"
import type { Invoice } from "@/core/types/invoice-types"
import type { Setting } from "@/core/types/setting-types"

export const customer: Customer = { id: 5, name: "Omar Test", company: "Gulf <b>Horizon</b> & Sons", phone: "0510000001", email: "omar@example.com", address: "Al Quoz, Dubai", country: "UAE", tax_id: "100000000000001", default_currency: "AED", notes: "", is_active: true, created_at: "" }

export const company: Setting = { company_name: "Test Transport L.L.C", company_address: "Deira, Dubai", company_phone: "04 111 1111, 050 222 2222", company_email: "office@example.com", company_trn: "123", bank_name: "Test Bank", bank_account_name: "", bank_account_no: "001", bank_iban: "AE00", bank_branch: "", bank_swift: "TESTAEXX", invoice_prefix: "INV", invoice_include_year: true, invoice_padding: 4, next_invoice_number: 2, invoice_number_preview: "INV-2026-0002", updated_at: "" }

export function makeInvoice(patch: Partial<Invoice> = {}): Invoice {
	return {
		id: 7, invoice_number: "INV-2026-0001", customer_id: 5, customer, vehicle_id: 2, vehicle: { id: 2, customer_id: 5, vehicle_number: "DXB A 1", vehicle_type: "Truck", model: "", created_at: "" }, currency: "AED", issue_date: "2026-12-01T00:00:00Z", due_date: "2026-12-31T00:00:00Z", period_from: null, period_to: null, ref_number: "", attention: "", project_name: "", payment_terms: "", subtotal: 200, tax_total: 5, deduction_total: 0, total: 205, paid_amount: 0, status: "unpaid", notes: "", cancelled_at: null, cancel_reason: "", closed_at: null, close_note: "", written_off: 0, is_overdue: false, created_at: "", payments: [], deductions: [],
		items: [
			{ id: 1, invoice_id: 7, description: "Transport\nto Sharjah", quantity: 1, unit_price: 100, discount_percent: 0, tax_percent: 5, amount: 100 },
			{ id: 2, invoice_id: 7, description: "Toll", quantity: 2, unit_price: 50, discount_percent: 0, tax_percent: 0, amount: 100 },
		],
		...patch,
	}
}
