import * as format from "@/core/utils/format"
import * as balance from "@/core/utils/invoice-balance"
import * as calc from "@/core/utils/invoice-calc"
import * as vat from "@/core/utils/invoice-vat"
import * as password from "@/core/utils/password"
import * as period from "@/core/utils/period"
import * as validation from "@/core/utils/validation"
import * as vehicle from "@/core/utils/vehicle"
import { fillHeight } from "@/features/invoices/document/invoice-html"
import cases from "./fixtures/web-cases.json"

type Helper = (...args: unknown[]) => unknown
interface Case {
	input: unknown[]
	output?: unknown
}

const modules: Record<string, Record<string, unknown>> = { format, calc, vat, balance, period, password, validation, vehicle, layout: { fillHeightFor: fillHeight } }

beforeAll(() => jest.useFakeTimers({ now: new Date(cases.today) }))
afterAll(() => jest.useRealTimers())

// the web app writes "-0.00" for amounts that round to zero; the app shows "0.00"
const withoutMinusZero = (value: unknown) => (typeof value === "string" ? value.replace(/-(0\.00)$/, "$1") : value)
const plain = (value: unknown) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)))

for (const [name, functions] of Object.entries(modules)) {
	const recorded = (cases as unknown as Record<string, Record<string, Case[]>>)[name]
	describe(`${name} answers like the web app`, () => {
		it.each(Object.keys(recorded))("%s", (functionName) => {
			const helper = functions[functionName] as Helper
			for (const { input, output } of recorded[functionName]) {
				expect({ input, output: plain(helper(...input)) }).toEqual({ input, output: withoutMinusZero(output) })
			}
		})
	})
}
