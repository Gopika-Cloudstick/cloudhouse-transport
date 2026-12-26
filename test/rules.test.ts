import { DEFAULT_LOCALE, resetLocale, setLocale, zoneOffsetMs } from "@/core/locale"
import { moduleOn, PERMISSIONS, userCan } from "@/core/permissions"
import { checkExpense } from "@/core/rules/expense-rules"
import { checkInvoiceForm, dueLabel, dueNote, hasExtraDecimals, initialFormState, invoiceActions, statusLabel, toInvoicePayload, withIssueDate, withVat } from "@/core/rules/invoice-rules"
import type { InvoiceFormState } from "@/core/rules/invoice-rules"
import { checkPayment, defaultPaymentDate, paymentMath, runningBalances } from "@/core/rules/payment-rules"
import { previewNumber } from "@/core/rules/settings-rules"
import type { InvoiceStatus } from "@/core/types/invoice-types"
import { addFiles } from "@/core/utils/attachments"
import { invoiceFileName, shareMessage, whatsappNumber } from "@/core/utils/invoice-share"
import { bytesToBase64 } from "@/core/utils/base64"
import { formatCompact, formatDateTime, formatMoney, todayInput, withCurrency } from "@/core/utils/format"
import { amountInWords } from "@/core/utils/invoice-calc"
import { toQueryString } from "@/core/utils/query"
import { supportOutcome } from "@/features/settings/support-access-screen"

import { makeInvoice } from "./fixtures/invoice"

beforeAll(() => jest.useFakeTimers({ now: new Date("2026-12-15T21:30:00Z") }))
afterAll(() => jest.useRealTimers())

const filled = (patch: Partial<InvoiceFormState> = {}): InvoiceFormState => {
	const state = initialFormState(undefined, true)
	return { ...state, lines: [{ ...state.lines[0], description: "Transport", unit_price: "100" }], ...patch }
}
const messages = (state: InvoiceFormState) => checkInvoiceForm(state).map((problem) => problem.message)

describe("invoice form", () => {
	it("starts on today's date in Dubai, which is already the next day, without a due date", () => {
		expect(filled()).toMatchObject({ issueDate: "2026-12-16", dueDate: "" })
	})
	it("needs no due date, and sends none", () => {
		expect(messages(filled({ dueDate: "" }))).toEqual([])
		expect(toInvoicePayload(filled(), 3, 9).due_date).toBe("")
	})
	it("takes a due date from the invoice date on", () => {
		expect(messages(filled({ dueDate: "2026-12-16" }))).toEqual([])
		expect(messages(filled({ dueDate: "2026-12-15" }))).toEqual(["Due date cannot be before the issue date"])
		expect(toInvoicePayload(filled({ dueDate: "2026-12-31" }), 3, 9).due_date).toBe("2026-12-31")
	})
	it("keeps an invoice's due date when editing, also when it has none", () => {
		expect(initialFormState(makeInvoice({ due_date: "2026-12-31T00:00:00Z" }), true).dueDate).toBe("2026-12-31")
		expect(initialFormState(makeInvoice({ due_date: null }), true).dueDate).toBe("")
	})
	it("accepts a complete form", () => expect(messages(filled())).toEqual([]))
	it("needs one line", () => expect(messages(initialFormState(undefined, true))).toContain("Add at least one line with a description"))
	it("names the line that has a price but no description", () => {
		const state = filled()
		expect(messages({ ...state, lines: [...state.lines, { ...state.lines[0], description: " " }] })).toEqual(["Item 2 has a price but no description"])
	})
	it("allows negative lines as long as the total stays above 0", () => {
		const state = filled()
		const negative = (unit_price: string) => ({ ...state, lines: [...state.lines, { ...state.lines[0], description: "Returned", unit_price }] })
		expect(messages(negative("-40"))).toEqual([])
		expect(messages(negative("-100"))).toContain("The invoice total must be greater than 0")
		expect(messages(negative("-140"))).toContain("The invoice total cannot be negative")
	})
	it("needs both ends of the period", () => expect(messages(filled({ periodFrom: "2026-12-01" }))).toEqual(["Enter both the start and the end of the invoice period"]))
	it("keeps deductions below the total", () => {
		expect(messages(filled({ deductions: [{ description: "Advance", amount: "105" }] }))).toEqual(["Deductions must be less than the invoice total"])
		expect(messages(filled({ deductions: [{ description: "", amount: "5" }] }))).toEqual(["Every deduction needs a description and an amount"])
	})
	it("refuses more decimals than the server keeps", () => {
		expect(["1.125", "0.001", "10.999"].every(hasExtraDecimals)).toBe(true)
		expect(["1", "1.5", "1.25", "1.500"].some(hasExtraDecimals)).toBe(false)
	})
	it("moves the due date along with a later invoice date", () => {
		expect(withIssueDate(filled({ dueDate: "2027-01-15" }), "2027-03-01").dueDate).toBe("2027-03-01")
		expect(withIssueDate(filled(), "2027-03-01").dueDate).toBe("")
	})
	it("sets every line's VAT when VAT is switched", () => {
		const off = withVat(filled(), false)
		expect(off.lines[0].tax_percent).toBe("0")
		expect(withVat(off, true).lines[0].tax_percent).toBe("5")
	})
	it("sends only lines with a description, as numbers", () => {
		const state = filled()
		const payload = toInvoicePayload({ ...state, lines: [...state.lines, { ...state.lines[0], description: "", unit_price: "" }] }, 3, 9)
		expect(payload).toMatchObject({ customer_id: 3, vehicle_id: 9, currency: "AED", items: [{ description: "Transport", quantity: 1, unit_price: 100, discount_percent: 0, tax_percent: 5 }] })
		expect(payload.items).toHaveLength(1)
	})
})

describe("what can be done with an invoice", () => {
	const all = { edit: true, manage: true, remove: true, pay: true }
	const allowed = (status: InvoiceStatus, paid_amount: number, rights = all) =>
		Object.entries(invoiceActions({ status, total: 100, paid_amount }, rights))
			.filter(([, can]) => can)
			.map(([action]) => action)
			.sort()
	it.each([
		["unpaid", 0, ["cancel", "edit", "pay", "remove", "share"]],
		["partial", 40, ["cancel", "close", "pay", "remove", "share", "viewPayments"]],
		["paid", 100, ["cancel", "remove", "share", "viewPayments"]],
		["cancelled", 0, ["remove", "reopen"]],
		["closed", 40, ["remove", "reopen", "share"]],
	] as const)("%s", (status, paid, expected) => expect(allowed(status, paid)).toEqual([...expected]))
	it("offers nothing but sharing without permissions", () => expect(allowed("unpaid", 0, { edit: false, manage: false, remove: false, pay: false })).toEqual(["share"]))
	it("labels and due notes", () => {
		expect(statusLabel("partial", true)).toBe("Overdue · partial")
		expect(dueNote({ status: "unpaid", due_date: "2026-12-15" })).toEqual({ text: "1 day overdue", bad: true })
		expect(dueNote({ status: "unpaid", due_date: "2026-12-16" }).text).toBe("Due today")
		expect(dueNote({ status: "unpaid", due_date: null })).toEqual({ text: "Invoice on due", bad: false })
		expect(dueNote({ status: "paid", due_date: null }).text).toBe(dueNote({ status: "paid", due_date: "2026-12-15" }).text)
		expect(dueLabel({ due_date: null })).toBe("Invoice on due")
		expect(shareMessage(makeInvoice({ due_date: null }), "Test")).toContain("Invoice on due")
		expect(shareMessage(makeInvoice({ due_date: "2026-12-31T00:00:00Z" }), "Test")).toContain("Due date: 31 Dec 2026")
		expect(dueLabel({ due_date: "2026-12-31" })).toBe("Due 31 Dec 2026")
	})
})

describe("payments", () => {
	it("pays the exact balance in full, and whole numbers in part", () => {
		expect(checkPayment("full", "", 99.5, "2026-12-16", "2026-12-01")).toEqual({})
		expect(checkPayment("partial", "50", 99.5, "2026-12-16", "2026-12-01")).toEqual({})
		expect(checkPayment("partial", "99.5", 99.5, "2026-12-16", "2026-12-01")).toEqual({})
		expect(checkPayment("partial", "50.5", 99.5, "2026-12-16", "2026-12-01").amount).toMatch(/whole number/)
		expect(checkPayment("partial", "120", 99.5, "2026-12-16", "2026-12-01").amount).toMatch(/not more than the balance/)
	})
	it("limits the date to between the invoice date and today", () => {
		expect(checkPayment("full", "", 10, "2026-12-17", "2026-12-01").paidOn).toMatch(/future/)
		expect(checkPayment("full", "", 10, "2026-11-30", "2026-12-01").paidOn).toMatch(/before the invoice date/)
		expect(defaultPaymentDate("2026-12-20")).toBe("2026-12-20")
	})
	it("offers to close only after a part payment that leaves a balance", () => {
		expect(paymentMath("partial", "40", 100, true)).toMatchObject({ remaining: 60, canClose: true })
		expect(paymentMath("partial", "100", 100, true).canClose).toBe(false)
		expect(paymentMath("full", "", 100, true).canClose).toBe(false)
		expect(paymentMath("partial", "40", 100, false).canClose).toBe(false)
	})
	it("shows the balance after every payment", () => {
		const payments = [{ amount: 30.1 }, { amount: 69.9 }] as Parameters<typeof runningBalances>[1]
		expect(runningBalances(100, payments).map((row) => row.after)).toEqual([69.9, 0])
	})
})

describe("other rules", () => {
	it("checks expenses", () => {
		const good = { date: "2026-12-16", categoryId: "1", description: "Diesel", amount: "12.50", reference: "", notes: "" }
		expect(checkExpense(good)).toEqual({})
		expect(checkExpense({ ...good, amount: "12.505", date: "2026-12-17", description: " " })).toEqual({ amount: "Amount can have at most 2 decimal places", date: "Expense date cannot be in the future", description: "Description is required" })
	})
	it("previews the next invoice number", () => {
		expect(previewNumber("inv ", true, 4, 148)).toBe("INV-2026-0148")
		expect(previewNumber("", false, 3, 7)).toBe("007")
	})
	it("keeps attachments within the limits", () => {
		const file = (name: string, type = "image/jpeg", size = 1000) => ({ uri: "file:///" + name, name, type, size })
		const result = addFiles([], [file("a.jpg"), file("b.exe", "application/x-msdownload"), file("c.pdf", "application/pdf", 6 * 1024 * 1024), ...["1", "2", "3", "4"].map((n) => file(n + ".jpg"))], 1)
		expect(result.files).toHaveLength(4)
		expect(result.problems).toHaveLength(3)
	})
	it("follows the server's permission list", () => {
		const user = { id: 1, name: "A", email: "a@b.co", role: "mechanic", permissions: ["invoice.view"] }
		expect(userCan(user, PERMISSIONS.invoiceView)).toBe(true)
		expect(userCan(user, PERMISSIONS.invoiceDelete)).toBe(false)
		expect(userCan(null, PERMISSIONS.invoiceView)).toBe(false)
	})
	it("allows nothing when the session has no permission list", () => {
		const old = { id: 1, name: "A", email: "a@b.co", role: "mechanic" }
		for (const permission of Object.values(PERMISSIONS)) expect(userCan(old, permission)).toBe(false)
	})
	it("knows which modules are on", () => {
		const user = { id: 1, name: "A", email: "a@b.co", role: "mechanic", permissions: [], modules: ["dashboard", "customers"] }
		expect(moduleOn(user, "customers")).toBe(true)
		expect(moduleOn(user, "expenses")).toBe(false)
		expect(moduleOn({ ...user, modules: undefined }, "expenses")).toBe(true)
		expect(moduleOn(null, "customers")).toBe(false)
	})
	it("encodes bytes as base64", () => {
		const bytes = (text: string) => new Uint8Array([...text].map((c) => c.charCodeAt(0)))
		expect(["", "f", "fo", "foo", "foob", "fooba", "foobar"].map((t) => bytesToBase64(bytes(t)))).toEqual(["", "Zg==", "Zm8=", "Zm9v", "Zm9vYg==", "Zm9vYmE=", "Zm9vYmFy"])
		expect(bytesToBase64(new Uint8Array([255, 0, 254]))).toBe("/wD+")
	})
	it("makes WhatsApp numbers, file names and addresses", () => {
		expect(whatsappNumber("0501234567", "UAE")).toBe("971501234567")
		expect(whatsappNumber("+91 98765", "Other")).toBe("9198765")
		expect(invoiceFileName("INV/2026 1")).toBe("Invoice-INV_2026_1.pdf")
		expect(toQueryString({ search: "a&b", page: 0, status: "" })).toBe("?search=a%26b&page=0")
	})
})

describe("business locale", () => {
	afterEach(() => resetLocale())
	const business = { id: 2, name: "Riyadh Haulage", code: "riyadh", status: "active", currency: "SAR", currency_major_name: "Riyals", currency_minor_name: "Halalas", currency_decimals: 2, timezone: "Asia/Riyadh", tax_label: "VAT", tax_id_label: "VAT No.", logo_updated_at: null }

	it("defaults to AED in Dubai, as the first business always had", () => {
		expect(DEFAULT_LOCALE.currency).toBe("AED")
		expect(formatMoney(1234.5)).toBe("AED 1,234.50")
		expect(withCurrency("Amount")).toBe("Amount (AED)")
		expect(amountInWords(6804.5)).toBe("AED Six Thousand Eight Hundred Four and Fifty Fils Only")
		// 21:30 UTC on 15 Dec is already 16 Dec in Dubai
		expect(todayInput()).toBe("2026-12-16")
	})
	it("follows the business's currency and time zone", () => {
		setLocale(business)
		expect(formatMoney(1234.5)).toBe("SAR 1,234.50")
		expect(formatCompact(2500)).toBe("SAR 2.5K")
		expect(withCurrency("Unit price")).toBe("Unit price (SAR)")
		expect(amountInWords(10.25)).toBe("SAR Ten and Twenty Five Halalas Only")
		// 21:30 UTC is 00:30 the next day in Riyadh (UTC+3)
		expect(todayInput()).toBe("2026-12-16")
		expect(formatDateTime("2026-12-15T21:30:00Z")).toBe("16 Dec 2026, 00:30")
		expect(previewNumber("INV", true, 4, 7)).toBe("INV-2026-0007")
	})
	it("uses the zone's real offset, daylight saving time included", () => {
		expect(zoneOffsetMs("Asia/Dubai", Date.UTC(2026, 0, 1))).toBe(4 * 3600000)
		expect(zoneOffsetMs("Asia/Kolkata", Date.UTC(2026, 0, 1))).toBe(5.5 * 3600000)
		expect(zoneOffsetMs("Europe/London", Date.UTC(2026, 6, 1))).toBe(3600000)
		expect(zoneOffsetMs("Europe/London", Date.UTC(2026, 0, 1))).toBe(0)
		setLocale({ ...business, timezone: "America/New_York" })
		// 21:30 UTC on 15 Dec is 16:30 the same day in New York
		expect(todayInput()).toBe("2026-12-15")
	})
	it("keeps the defaults for a session without a business", () => {
		setLocale(undefined)
		expect(formatMoney(1)).toBe("AED 1.00")
	})
})

describe("support access history", () => {
	it("says how a session ended", () => {
		expect(supportOutcome({ state: "active", ended_by: "" })).toBe("")
		expect(supportOutcome({ state: "ended", ended_by: "business_user" })).toBe("Ended in the app")
		expect(supportOutcome({ state: "ended", ended_by: "expired" })).toBe("Time ran out")
		expect(supportOutcome({ state: "ended", ended_by: "something new" })).toBe("Ended")
		expect(supportOutcome({ state: "ended", ended_by: "replaced" })).toBe("Code replaced before use")
		expect(supportOutcome({ state: "ended", ended_by: "" })).toBe("Time ran out")
	})
})
