import { initialFormState } from "@/core/rules/invoice-rules"
import { toPreviewInvoice } from "@/features/invoices/document/draft-preview"
import { buildInvoiceHtml } from "@/features/invoices/document/invoice-html"
import { company, customer, makeInvoice } from "./fixtures/invoice"

const html = (patch = {}, target: "print" | "screen" = "print") => buildInvoiceHtml(makeInvoice(patch), company, { target })

describe("invoice document", () => {
	it("prints everything the web document prints", () => {
		const page = html({ ref_number: "R-9", attention: "Mr X", project_name: "Bridge", payment_terms: "Net 30", notes: "Thanks", period_from: "2026-11-01", period_to: "2026-11-30" })
		for (const text of ["TAX INVOICE", "Test Transport L.L.C", "TRN : 123", "04 111 1111", "01-12-2026", "31-12-2026", "01-11-2026 to 30-11-2026", "INV-2026-0001", "Ref Number :", "R-9", "Attn: <b>Mr X</b>", "Project name :- <b>Bridge</b>", "Phone: 0510000001", "AED 200.00", "Total VAT", "Total Including VAT", "AED 205.00", "AED Two Hundred Five Only", "Payment terms:", "Net 30", "Notes:", "Account No. 001", "IBAN : AE00", "SWIFT CODE: TESTAEXX", "TEST TRANSPORT L.L.C", "does not require a signature or company stamp"]) expect(page).toContain(text)
	})
	it("leaves out empty details", () => {
		for (const text of ["Ref Number", "Attn:", "Invoice period", "Payment terms:", "Notes:", "Branch:", "CANCELLED</div>", "Less:"]) expect(html()).not.toContain(text)
	})
	it("never lets customer text become part of the page", () => {
		const page = html({ notes: "<script>alert(1)</script>" })
		expect(page).not.toContain("<script>")
		expect(page).not.toContain("<b>Horizon</b>")
		expect(page).toContain("Gulf &lt;b&gt;Horizon&lt;/b&gt; &amp; Sons")
	})
	it("marks a 0% line as not included only when another line has VAT", () => {
		expect(html()).toContain("Not included")
		expect(html({ items: [makeInvoice().items![1]] })).not.toContain("Not included")
	})
	it("lists deductions and the net amount", () => {
		const page = html({ deductions: [{ id: 1, invoice_id: 7, description: "Advance", amount: 5 }], total: 200 })
		for (const text of ["before deductions", "Less: Advance", "-AED 5.00", "Net Payable Amount", "AED 200.00"]) expect(page).toContain(text)
	})
	it("stamps cancelled invoices", () => expect(html({ status: "cancelled" })).toContain('<div class="cancelled">CANCELLED</div>'))
	it("shrinks every size for iOS", () => expect(buildInvoiceHtml(makeInvoice(), company, { target: "print", scale: 0.75 })).toContain("font-size:8.25px"))
	it("previews a form before it has a number", () => {
		const state = initialFormState(undefined, true)
		const draft = toPreviewInvoice({ customer, vehicle: null, state: { ...state, lines: [{ ...state.lines[0], description: "Trip", unit_price: "43.5" }] } })
		expect(draft).toMatchObject({ invoice_number: "AUTO", subtotal: 43.5, tax_total: 2.18, total: 45.68 })
	})
})
