// Records what the web app's own helper functions answer, so the tests can prove the mobile copies answer the same.
// Run it again when the web rules change:  node scripts/make-parity-cases.mjs ../billing-app
// It only reads the web app; the result goes to test/fixtures/web-cases.json.
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"

const ts = createRequire(import.meta.url)("typescript")
const web = resolve(process.argv[2] ?? "../billing-app")
const source = resolve(web, "frontend/src")
const loaded = new Map()

function load(path) {
	const file = resolve(source, path + ".ts")
	if (loaded.has(file)) return loaded.get(file)
	const module = { exports: {} }
	loaded.set(file, module.exports)
	const code = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
	new Function("require", "module", "exports", code)((name) => load(name.replace("@/", "")), module, module.exports)
	return loaded.set(file, module.exports).get(file)
}

const TODAY = "2026-12-15T06:30:00Z"
const RealDate = Date
globalThis.Date = class extends RealDate {
	constructor(...args) {
		super(...(args.length ? args : [TODAY]))
	}
	static now() {
		return new RealDate(TODAY).getTime()
	}
}

const format = load("common/utils/format")
const calc = load("common/utils/invoice-calc")
const vat = load("common/utils/invoice-vat")
const balance = load("common/utils/invoice-balance")
const period = load("common/utils/period")
const password = load("common/utils/password")
const validation = load("common/utils/validation")
const vehicle = load("common/utils/vehicle")
const layout = load("modules/invoices/utils/invoice-layout")

const each = (fn, ...inputs) => inputs.map((input) => ({ input, output: fn(...input) }))
const amounts = [0, 1, 0.01, 0.5, 5, 12.3, 999.99, 1000, 1234.5, 6804, 19999.95, 100000, 1234567.89, 999999999999.99]
const people = [{ name: "Omar", company: "Gulf LLC" }, { name: "Gulf LLC", company: "gulf llc" }, { name: "Chen", company: "" }, { name: "  Sara ", company: " Star " }]
const emails = ["", "a@b.co", "bad", "a b@c.com", "x@y", " ok@example.com ", "first.last+tag@sub.example.ae"]
const passwords = ["", "short1", "allletters", "12345678", "Letters123", "بتثجحخد1", "a1".repeat(40), "Üñîçødé99"]
const rows = [
	[],
	[{ vehicle_number: "", vehicle_type: "", model: "" }],
	[{ vehicle_number: " a 1 ", vehicle_type: "Truck", model: "" }, { vehicle_number: "A 1", vehicle_type: "", model: "" }],
	[{ vehicle_number: "", vehicle_type: "Van", model: "" }, { vehicle_number: "B 2", vehicle_type: " Van ", model: "X" }],
]

const cases = {
	today: TODAY,
	format: {
		formatMoney: each(format.formatMoney, ...[...amounts, -45.5, -0.001].map((value) => [value, "AED"])),
		formatCompact: each(format.formatCompact, ...[0, 12, 999, 1000, 1250, 15500, 999949, 999950, 1000000, 2500000, 1234567890].map((value) => [value, "AED"])),
		formatDate: each(format.formatDate, ["2026-12-15T00:00:00Z"], ["2026-01-05"], ["2024-02-29T20:30:00Z"]),
		addDays: each(format.addDays, ["2026-12-15", 30], ["2024-02-28", 1], ["2026-03-01", -1], ["2026-12-31", 1]),
		daysUntil: each(format.daysUntil, ["2026-12-15"], ["2026-12-12"], ["2027-01-14T00:00:00Z"]),
		todayInput: each(format.todayInput, []),
		customerLabel: each(format.customerLabel, ...people.map((person) => [person])),
		customerPersonName: each(format.customerPersonName, ...people.map((person) => [person])),
	},
	calc: {
		amountInWords: each(calc.amountInWords, ...[...amounts, 11, 15, 20, 21, 100, 110, 115.15, 1000000, 2000000000].map((value) => [value])),
		formatNumber: each(calc.formatNumber, [720], [17280.5], [0.1], [2.5], [100]),
		formatInvoiceDate: each(calc.formatInvoiceDate, ["2026-08-04T00:00:00Z"], [null], [""]),
	},
	vat: {
		normalizeVatPercent: each(vat.normalizeVatPercent, [0], ["0"], [5], ["5"], [3], [""], [null]),
		invoiceHasVat: each(vat.invoiceHasVat, [[]], [null], [[{ tax_percent: 0 }]], [[{ tax_percent: 0 }, { tax_percent: 5 }]]),
	},
	balance: { invoiceBalance: each(balance.invoiceBalance, ...["unpaid", "partial", "paid", "cancelled", "closed"].map((status) => [{ status, total: 1000.1, paid_amount: 400.05 }]), [{ status: "paid", total: 10, paid_amount: 10.5 }]) },
	period: { periodRange: each(period.periodRange, ...["all", "today", "this_week", "this_month", "last_month", "this_year"].map((key) => [key]), ["custom", "2026-01-02", ""], ["custom", "", "2026-02-03"]) },
	password: { passwordRuleError: each(password.passwordRuleError, ...passwords.map((value) => [value, "user1@example.com"]), ["user1@example.com", "User1@example.com"]) },
	validation: {
		emailError: each(validation.emailError, ...emails.flatMap((value) => [[value], [value, true]])),
		phoneError: each(validation.phoneError, [""], ["", true], ["0501234567"], ["050"], ["05a1234567"]),
		sanitizePhone: each(validation.sanitizePhone, ["+971 50-123 4567"], ["abc"], ["0501234567899"]),
	},
	vehicle: { checkVehicleRows: each(vehicle.checkVehicleRows, ...rows.map((list) => [list])) },
	layout: { fillHeightFor: each(layout.fillHeightFor, [[]], [["a"]], [["a\nb\nc", "d"]], [Array(10).fill("x")], [Array(20).fill("x")]) },
}

globalThis.Date = RealDate
const commit = execFileSync("git", ["-C", web, "rev-parse", "--short", "HEAD"]).toString().trim()
writeFileSync(new URL("../test/fixtures/web-cases.json", import.meta.url), JSON.stringify({ web_commit: commit, ...cases }, null, "\t") + "\n")
console.log("Saved the answers of the web app at", commit)
