import { resetLocale, setLocale } from "@/core/locale"
import { initialFormState } from "@/core/rules/invoice-rules"
import { toPreviewInvoice } from "@/features/invoices/document/draft-preview"
import { buildInvoiceHtml, safeLogo } from "@/features/invoices/document/invoice-html"
import { company, customer, makeInvoice } from "./fixtures/invoice"

const html = (patch = {}, target: "print" | "screen" = "print") => buildInvoiceHtml(makeInvoice(patch), company, { target })
/** The words a reader sees: the page without its styles and tags. */
const words = (page: string) => page.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([,.])/g, "$1")

describe("invoice document", () => {
	it("prints the business's tax wording, currency, footer note and logo", () => {
		const logo = "data:image/png;base64,iVBORw0KGgo="
		setLocale({ id: 2, name: "R", code: "r", status: "active", currency: "SAR", currency_decimals: 2, currency_minor_name: "Halalas", timezone: "Asia/Riyadh", tax_label: "VAT", tax_id_label: "TRN", logo_updated_at: null })
		try {
			const raw = buildInvoiceHtml(makeInvoice({ currency: "SAR" }), { ...company, tax_label: "GST", tax_id_label: "GSTIN", invoice_footer_note: "Goods once sold are not returned" }, { target: "print", logo })
			const page = words(raw)
			for (const text of ["GSTIN : 123", "GSTIN : 100000000000001", "Unit Price (SAR)", "GST Rate", "GST Amount (SAR)", "Total GST SAR 5.00", "Total Including GST SAR 205.00", "In Words SAR Two Hundred Five Only", "Goods once sold are not returned"]) expect(page).toContain(text)
			expect(page).not.toMatch(/\bVAT\b|\bTRN\b|AED/)
			expect(raw).toContain(`<img class="logo" src="${logo}"`)
		} finally {
			resetLocale()
		}
	})
	it("never puts anything but an image data URI in the page as the logo", () => {
		for (const logo of ["javascript:alert(1)", "https://example.com/x.png", 'data:image/png;base64,AA"><script>', "data:image/svg+xml;base64,PHN2Zz4="]) {
			expect(safeLogo(logo)).toBe("")
			expect(buildInvoiceHtml(makeInvoice(), company, { target: "print", logo })).not.toContain("<img")
		}
	})
	it("prints every detail of a tax invoice", () => {
		const page = words(html({ ref_number: "R-9", attention: "Mr X", project_name: "Bridge", payment_terms: "Net 30", notes: "Thanks", period_from: "2026-11-01", period_to: "2026-11-30" }))
		for (const text of ["TAX INVOICE", "Test Transport L.L.C", "Deira, Dubai", "Phone: 04 111 1111, 050 222 2222", "Email office@example.com", "TRN : 123", "Omar Test", "Al Quoz, Dubai", "Phone: 0510000001", "TRN : 100000000000001", "Attn: Mr X", "Project name: Bridge", "Invoice No: INV-2026-0001", "Invoice Date : 01-12-2026", "Invoice Due date : 31-12-2026", "Invoice period : 01-11-2026 to 30-11-2026", "Ref Number : R-9", "SL. No Description Quantity (Nos) Unit Price (AED) Discount VAT Rate Taxable value (AED) VAT Amount (AED) Gross Amount (AED)", "Transport to Sharjah", "Not included", "Taxable Amount AED 200.00", "Total VAT AED 5.00", "Total Including VAT AED 205.00", "In Words AED Two Hundred Five Only", "Payment terms: Net 30", "Notes: Thanks", "Please make all cheques payable to: BANK DETAILS: TEST TRANSPORT L.L.C Account No. 001 IBAN : AE00 Test Bank SWIFT CODE: TESTAEXX", "does not require a signature or company stamp"]) expect(page).toContain(text)
	})
	it("leaves out empty details", () => {
		const page = words(html())
		for (const text of ["Ref Number", "Attn", "Project", "Invoice period", "Payment terms", "Notes", "Branch", "CANCELLED", "Less:"]) expect(page).not.toContain(text)
	})
	it("asks for cheques to the company when there are no bank details", () => {
		const page = words(buildInvoiceHtml(makeInvoice(), { ...company, bank_name: "", bank_account_no: "", bank_iban: "", bank_swift: "" }, { target: "print" }))
		expect(page).toContain("Please make all cheques payable to: TEST TRANSPORT L.L.C")
		expect(page).not.toContain("BANK DETAILS")
	})
	it("uses no colours: only black, white and greys", () => {
		const page = html({ status: "cancelled" })
		const hex = page.match(/#[0-9a-f]{3,6}\b/gi) ?? []
		expect(hex.length).toBeGreaterThan(0)
		for (const value of hex) {
			const digits = value.length === 4 ? value.slice(1).split("") : [value.slice(1, 3), value.slice(3, 5), value.slice(5, 7)]
			expect(new Set(digits.map((digit) => digit.toLowerCase())).size).toBe(1)
		}
		for (const value of page.match(/rgba?\([^)]*\)/g) ?? []) expect(value).toMatch(/^rgba?\(0,0,0[,)]/)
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
		for (const text of ["Total Including VAT (before deductions) AED 205.00", "Less: Advance -AED 5.00", "Net Payable Amount AED 200.00"]) expect(words(page)).toContain(text)
	})
	it("prints \"Less:\" once when the deduction already starts with it", () => {
		const page = words(html({ deductions: [{ id: 1, invoice_id: 7, description: "Less: recovery of advance", amount: 5 }, { id: 2, invoice_id: 7, description: "LESS : penalty", amount: 1 }], total: 199 }))
		expect(page).toContain("Less: recovery of advance -AED 5.00")
		expect(page).toContain("Less: penalty -AED 1.00")
		expect(page).not.toMatch(/less\s*:\s*less/i)
	})
	it("prints the agreed due date, or Invoice on due when there is none", () => {
		expect(words(html({ due_date: null }))).toContain("Invoice Due date : Invoice on due")
		expect(words(html({ due_date: "2026-12-01T00:00:00Z" }))).not.toContain("Invoice on due")
	})
	it("lets only the item table grow to fill the page, never the totals", () => {
		const page = html()
		expect(page).toMatch(/<table class="items">[\s\S]*<tr class="fill">[\s\S]*<\/table>\s*<table class="totals">/)
		expect(page).toContain(".items{flex:1 0 auto}")
		expect(page).toContain("min-height:1040px")
		expect(page).not.toMatch(/class="fill" style=/)
	})
	it("stamps cancelled invoices", () => expect(html({ status: "cancelled" })).toContain('<div class="cancelled">CANCELLED</div>'))
	it("shrinks every size for iOS", () => expect(buildInvoiceHtml(makeInvoice(), company, { target: "print", scale: 0.75 })).toContain("font-size:8.25px"))
	it("previews a form before it has a number", () => {
		const state = initialFormState(undefined, true)
		const draft = toPreviewInvoice({ customer, vehicle: null, state: { ...state, lines: [{ ...state.lines[0], description: "Trip", unit_price: "43.5" }] } })
		expect(draft).toMatchObject({ invoice_number: "AUTO", subtotal: 43.5, tax_total: 2.18, total: 45.68 })
	})
})
