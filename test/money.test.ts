import { lineTaxable, lineTotals, lineVat, payableTotal, sumMoney } from "@/core/utils/invoice-calc"
import invoices from "./fixtures/server-money.json"

// amounts the real server saved for 240 lines, recorded by scripts/record-server-money.mjs
describe("money is calculated exactly like the server does", () => {
	it("gives every line's saved taxable value", () => {
		for (const invoice of invoices) for (const item of invoice.items) expect({ ...item, amount: lineTaxable(item) }).toEqual(item)
	})

	it("gives every invoice's saved totals", () => {
		for (const invoice of invoices) {
			const totals = lineTotals(invoice.items)
			expect(totals.taxable).toBe(invoice.subtotal)
			expect(totals.vat).toBe(invoice.tax_total)
			expect(payableTotal(totals.total, sumMoney(invoice.deductions))).toBe(invoice.total)
		}
	})

	it("rounds half a fils away from zero, where floating-point numbers fail", () => {
		expect(lineVat(43.5, 5)).toBe(2.18)
		expect(lineVat(-43.5, 5)).toBe(-2.18)
		expect(lineTaxable({ quantity: 1, unit_price: 1.15, discount_percent: 50, tax_percent: 5 })).toBe(0.58)
	})
})
