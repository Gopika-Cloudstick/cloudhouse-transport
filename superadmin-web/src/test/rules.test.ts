import { describe, expect, it } from "vitest"
import { passwordProblem, slugify } from "../pages/validation"
import { validateStep } from "../pages/business/BusinessWizard"
import { nextModuleSelection } from "../pages/ModulePicker"
import { logoProblem } from "../pages/business/BrandingTab"
import { readSession, writeSession } from "../auth/storage"
import { errorMessage, http, withAuditReason } from "../api/client"
import type { ModuleState, ProvisionInput } from "../api/types"
import { AxiosError, AxiosHeaders } from "axios"

const base: ProvisionInput = {
	name: "Gulf Haulage LLC",
	code: "",
	contact_name: "",
	contact_email: "",
	contact_phone: "",
	address: "",
	country: "AE", app_type: "mobile",
	currency: "AED",
	timezone: "Asia/Dubai",
	tax_label: "VAT",
	tax_id_label: "TRN",
	invoice_prefix: "INV",
	modules: [],
	staff: { name: "Owner", email: "owner@example.com", phone: "" },
}

describe("wizard rules", () => {
	it("makes a code from the name", () => {
		expect(slugify("Gulf Haulage LLC!")).toBe("gulf-haulage-llc")
		expect(slugify("  --A--  ")).toBe("a")
	})
	it("accepts a complete first step and an empty optional contact", () => {
		expect(validateStep("profile", base)).toEqual({})
		expect(validateStep("contact", base)).toEqual({})
		expect(validateStep("staff", base)).toEqual({})
	})
	it("reports each problem on its field", () => {
		const bad = { ...base, name: " ", code: "Bad Code", country: "UAE", invoice_prefix: "inv-1", tax_label: "" }
		expect(Object.keys(validateStep("profile", bad)).sort()).toEqual(["code", "country", "invoice_prefix", "name", "tax_label"])
		expect(validateStep("contact", { ...base, contact_email: "nope" })).toHaveProperty("contact_email")
		const staff = validateStep("staff", { ...base, staff: { name: "", email: "x@", phone: "123" } })
		expect(Object.keys(staff).sort()).toEqual(["staff_email", "staff_name", "staff_phone"])
	})
	it("edits without the fields that cannot change or live in Invoice settings", () => {
		const bad = { ...base, code: "Bad Code", invoice_prefix: "inv-1", tax_label: "" }
		expect(validateStep("profile", bad, false)).toEqual({})
		expect(validateStep("profile", { ...bad, name: "" }, false)).toHaveProperty("name")
	})
	it("asks for a strong console password", () => {
		expect(passwordProblem("short1", "a@b.co")).toMatch(/12/)
		expect(passwordProblem("onlyletterslong", "a@b.co")).toMatch(/number/)
		expect(passwordProblem("Good password 2026", "a@b.co")).toBe("")
	})
})

describe("modules", () => {
	const catalog: ModuleState[] = [
		{ key: "dashboard", name: "Dashboard", description: "", depends_on: [], core: true, enabled: true },
		{ key: "customers", name: "Customers", description: "", depends_on: [], core: false, enabled: true },
		{ key: "invoices", name: "Invoices", description: "", depends_on: ["customers"], core: false, enabled: true },
		{ key: "expenses", name: "Expenses", description: "", depends_on: [], core: false, enabled: true },
	]
	it("turns on what a module needs, and off what needs it", () => {
		expect(nextModuleSelection(catalog, ["dashboard"], "invoices", true)).toEqual(["dashboard", "customers", "invoices"])
		expect(nextModuleSelection(catalog, ["dashboard", "customers", "invoices", "expenses"], "customers", false)).toEqual(["dashboard", "expenses"])
	})
	it("keeps core modules on", () => {
		expect(nextModuleSelection(catalog, ["customers"], "dashboard", false)).toEqual(["dashboard", "customers"])
	})
})

describe("logo", () => {
	it("accepts PNG, JPEG and WEBP up to 1 MB only", () => {
		expect(logoProblem(new File(["x"], "a.png", { type: "image/png" }))).toBe("")
		expect(logoProblem(new File(["<svg/>"], "a.svg", { type: "image/svg+xml" }))).toMatch(/PNG/)
		expect(logoProblem(new File([new Uint8Array(1024 * 1024 + 1)], "a.jpg", { type: "image/jpeg" }))).toMatch(/1 MB/)
	})
})

describe("session storage", () => {
	it("forgets an expired token", () => {
		writeSession("token", 60, 1_000)
		expect(readSession(2_000)?.token).toBe("token")
		expect(readSession(61_001)).toBeNull()
		expect(sessionStorage.getItem("chp.platform.token")).toBeNull()
	})
})

describe("error messages", () => {
	it("shows the server's message, or a plain one", () => {
		const withBody = new AxiosError("x", "400", undefined, undefined, {
			status: 409, statusText: "", headers: {}, config: { headers: new AxiosHeaders() }, data: { error: "A business with the code x already exists" },
		})
		expect(errorMessage(withBody)).toBe("A business with the code x already exists")
		expect(errorMessage(new AxiosError("Network Error"))).toMatch(/reach the server/)
		expect(errorMessage(new Error("boom"), "fallback")).toBe("fallback")
	})
})

describe("content security policy", () => {
	it("allows the API's origin only", async () => {
		const { apiOrigin } = await import("../../vite.config")
		expect(apiOrigin("")).toBe("")
		expect(apiOrigin(undefined)).toBe("")
		expect(apiOrigin("https://api.example.com/some/path")).toBe("https://api.example.com")
		expect(() => apiOrigin("javascript:alert(1)")).toThrow()
	})
})

describe("the wizard's audit reason", () => {
	// a stand-in transport that answers with the reason header the request carried
	const echo = async (config: import("axios").InternalAxiosRequestConfig) => ({ data: config.headers.get("X-Audit-Reason") ?? null, status: 200, statusText: "OK", headers: {}, config })
	it("goes with the changes of one save, encoded, and only then", async () => {
		const seen = await withAuditReason("  Rebrand   for the client ✓ ", async () => [
			(await http.put("/x", {}, { adapter: echo })).data,
			(await http.get("/x", { adapter: echo })).data,
		])
		expect(seen[0]).toBe(encodeURIComponent("Rebrand for the client ✓"))
		expect(seen[1]).toBeNull()
		expect((await http.put("/x", {}, { adapter: echo })).data).toBeNull()
	})
	it("sends nothing without a reason, and clears it when the save fails", async () => {
		expect(await withAuditReason("", async () => (await http.post("/x", {}, { adapter: echo })).data)).toBeNull()
		await expect(withAuditReason("why", async () => Promise.reject(new Error("no")))).rejects.toThrow("no")
		expect((await http.delete("/x", { adapter: echo })).data).toBeNull()
	})
})
