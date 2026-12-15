// Records how the real server rounds money, by saving invoices on a TEST backend and reading the amounts back.
//   node scripts/record-server-money.mjs http://localhost:8096/api/v1 <email> <password>
// It creates and deletes invoices: the address must be a throwaway test backend on this computer, never the real one.
import { writeFileSync } from "node:fs"

const [, , api, email, password] = process.argv
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+\//.test(api ?? "")) throw new Error("Only a test backend on this computer is allowed")

let token = ""
async function call(method, path, body) {
	const response = await fetch(api + path, { method, headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: body && JSON.stringify(body) })
	const json = await response.json().catch(() => ({}))
	if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(json)}`)
	return json
}

const login = await call("POST", "/login", { email, password })
token = login.data.token
const base = "/users/" + login.data.user.id
const customers = (await call("GET", base + "/customer?page=0&limit=0&is_active=true")).message.data
let target
for (const customer of customers) {
	const vehicles = (await call("GET", `${base}/customer/${customer.id}/vehicle?page=0&limit=0`)).message.data ?? []
	if (vehicles.length > 0) target = { customer_id: customer.id, vehicle_id: vehicles[0].id }
	if (target) break
}
if (!target) throw new Error("The test backend needs a customer with a vehicle")

// a fixed sequence, so running it again gives the same cases
let seed = 20261215
const random = (max) => (seed = (seed * 48271) % 2147483647) % max
const known = [[1, 43.5, 0, 5], [1.12, 100, 0, 5], [3, 0.1, 0, 5], [1, 1.1, 50, 5], [7, 14.35, 12.5, 5], [2, -10.05, 0, 5], [0.01, 0.5, 0, 5], [1, 999999.99, 33.33, 5]]
const lines = [...known, ...Array.from({ length: 232 }, () => [(random(5000) + 1) / 100, (random(1000000) + 1) / 100, random(4) === 0 ? random(9900) / 100 : 0, random(4) === 0 ? 0 : 5])]
const invoices = []
for (let start = 0; start < lines.length; start += 20) {
	const items = lines.slice(start, start + 20).map(([quantity, unit_price, discount_percent, tax_percent], index) => ({ description: "Case " + (start + index + 1), quantity, unit_price, discount_percent, tax_percent }))
	const deductions = start % 40 === 0 ? [{ description: "Deduction", amount: 1.15 }] : []
	const { data } = await call("POST", base + "/invoice", { ...target, currency: "AED", issue_date: "2026-12-01", due_date: "2026-12-31", period_from: "", period_to: "", ref_number: "", attention: "", project_name: "", payment_terms: "", notes: "", items, deductions })
	const saved = (await call("GET", `${base}/invoice/${data.id}`)).data
	invoices.push({ items: saved.items.map(({ quantity, unit_price, discount_percent, tax_percent, amount }) => ({ quantity, unit_price, discount_percent, tax_percent, amount })), deductions: deductions.map((item) => item.amount), subtotal: saved.subtotal, tax_total: saved.tax_total, total: saved.total })
	await call("DELETE", `${base}/invoice/${data.id}/delete`)
}
writeFileSync(new URL("../test/fixtures/server-money.json", import.meta.url), JSON.stringify(invoices) + "\n")
console.log(`Saved ${lines.length} lines in ${invoices.length} invoices`)
