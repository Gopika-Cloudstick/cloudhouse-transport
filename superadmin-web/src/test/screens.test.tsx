import { describe, expect, it, vi, beforeEach } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { render } from "@testing-library/react"
import { renderPage } from "./render"
import { LoginPage } from "../pages/LoginPage"
import { CreateBusinessPage } from "../pages/CreateBusinessPage"
import { RequireAuth } from "../auth/RequireAuth"
import { ConfirmWithReason } from "../ui/Dialogs"
import { ModulesTab } from "../pages/business/ModulesTab"
import { LocaleTab } from "../pages/business/LocaleTab"
import type { BusinessDetail, SupportSession } from "../api/types"
import { LoginAsDialog, loginAsProblems } from "../pages/support/LoginAsDialog"
import { SupportBanner, SupportSessionsTable } from "../pages/support/SupportSessions"
import { writeSession } from "../auth/storage"
import { DangerTab, confirmable, deletionProblems } from "../pages/business/DangerTab"
import type { Business, BusinessDeletion, BusinessExport, BillingOverview, Charge } from "../api/types"
import { PlansPage, planProblems } from "../pages/billing/PlansPage"
import { BillingTab, PaymentDialog } from "../pages/billing/BillingTab"
import { Button } from "../ui/Form"
import { formatDate, formatDateTime } from "../ui/Status"
import { Shell } from "../layout/Shell"
import { BusinessesPage } from "../pages/BusinessesPage"

const api = vi.hoisted(() => ({
	login: vi.fn(),
	session: vi.fn(),
	moduleCatalog: vi.fn(),
	createBusiness: vi.fn(),
	modules: vi.fn(),
	updateModules: vi.fn(),
	updateLocale: vi.fn(),
	users: vi.fn(),
	loginAs: vi.fn(),
	supportSessions: vi.fn(),
	endSupportSession: vi.fn(),
	exports: vi.fn(),
	requestExport: vi.fn(),
	downloadExport: vi.fn(),
	deletions: vi.fn(),
	requestDeletion: vi.fn(),
	cancelDeletion: vi.fn(),
	confirmDeletion: vi.fn(),
	plans: vi.fn(),
	createPlan: vi.fn(),
	updatePlan: vi.fn(),
	billing: vi.fn(),
	assignPlan: vi.fn(),
	setSubscriptionStatus: vi.fn(),
	createCharge: vi.fn(),
	cancelCharge: vi.fn(),
	recordPayment: vi.fn(),
	dashboard: vi.fn(),
	businesses: vi.fn(),
	lifecycle: vi.fn(),
}))
vi.mock("../api/platform", () => ({ platformApi: api }))

const admin = { id: 1, name: "Ops", email: "ops@cloudhouse.test", is_active: true, last_login_at: null, created_at: "2026-12-22T10:00:00Z" }
const currencies = [
	{ code: "AED", symbol: "AED", name: "UAE Dirham", minor_name: "fils", decimals: 2 },
	{ code: "SAR", symbol: "SAR", name: "Saudi Riyal", minor_name: "halala", decimals: 2 },
]

beforeEach(() => {
	Object.values(api).forEach((fn) => fn.mockReset())
})

describe("sign-in", () => {
	it("checks the fields before calling the server", async () => {
		renderPage(<LoginPage />, { path: "/login-test", route: "/login-test" })
		await userEvent.click(screen.getByRole("button", { name: "Sign in" }))
		expect(screen.getByText("Enter your email address")).toBeInTheDocument()
		expect(screen.getByText("Enter your password")).toBeInTheDocument()
		expect(api.login).not.toHaveBeenCalled()
	})
	it("shows the server's answer when sign-in fails", async () => {
		const { AxiosError, AxiosHeaders } = await import("axios")
		api.login.mockRejectedValue(
			new AxiosError("x", "401", undefined, undefined, { status: 401, statusText: "", headers: {}, config: { headers: new AxiosHeaders() }, data: { error: "Wrong email or password" } }),
		)
		renderPage(<LoginPage />, { path: "/login-test", route: "/login-test" })
		await userEvent.type(screen.getByLabelText("Email"), "ops@cloudhouse.test")
		await userEvent.type(screen.getByLabelText("Password"), "wrong-password-1")
		await userEvent.click(screen.getByRole("button", { name: "Sign in" }))
		expect(await screen.findByRole("alert")).toHaveTextContent("Wrong email or password")
	})
	it("opens the console after signing in", async () => {
		api.login.mockResolvedValue({ token: "t", admin, expires_in: 3600 })
		api.session.mockResolvedValue({ admin, currencies })
		renderPage(<LoginPage />, { path: "/login-test", route: "/login-test" })
		await userEvent.type(screen.getByLabelText("Email"), "ops@cloudhouse.test")
		await userEvent.type(screen.getByLabelText("Password"), "right-password-1")
		await userEvent.click(screen.getByRole("button", { name: "Sign in" }))
		expect(await screen.findByText("home page")).toBeInTheDocument()
		expect(sessionStorage.getItem("chp.platform.token")).toBe("t")
	})
})

describe("guard", () => {
	it("sends a visitor without a session to sign-in", async () => {
		renderPage(<RequireAuth>secret</RequireAuth>, { path: "/businesses", route: "/businesses" })
		expect(await screen.findByText("login page")).toBeInTheDocument()
		expect(screen.queryByText("secret")).not.toBeInTheDocument()
	})
	it("lets a signed-in admin through", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		renderPage(<RequireAuth>secret</RequireAuth>, { path: "/businesses", route: "/businesses" })
		expect(await screen.findByText("secret")).toBeInTheDocument()
	})
})

describe("reason dialog", () => {
	it("needs a reason and passes it on trimmed", async () => {
		const onConfirm = vi.fn().mockResolvedValue(undefined)
		const onClose = vi.fn()
		render(<ConfirmWithReason title="Suspend business" message="m" confirmLabel="Suspend" onConfirm={onConfirm} onClose={onClose} />)
		await userEvent.click(screen.getByRole("button", { name: "Suspend" }))
		expect(screen.getByText(/at least 5 characters/)).toBeInTheDocument()
		expect(onConfirm).not.toHaveBeenCalled()
		await userEvent.type(screen.getByLabelText(/Reason/), "  Unpaid invoice  ")
		await userEvent.click(screen.getByRole("button", { name: "Suspend" }))
		await waitFor(() => expect(onConfirm).toHaveBeenCalledWith("Unpaid invoice"))
		expect(onClose).toHaveBeenCalled()
	})
	it("shows a failure and stays open", async () => {
		const onClose = vi.fn()
		render(<ConfirmWithReason title="t" message="m" confirmLabel="Go" onConfirm={() => Promise.reject(new Error("This business is suspended"))} onClose={onClose} />)
		await userEvent.type(screen.getByLabelText(/Reason/), "Because of reasons")
		await userEvent.click(screen.getByRole("button", { name: "Go" }))
		expect(await screen.findByRole("alert")).toHaveTextContent("This business is suspended")
		expect(onClose).not.toHaveBeenCalled()
	})
})

describe("create business", () => {
	it("walks through the steps and shows the one-time password", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		api.moduleCatalog.mockResolvedValue([
			{ key: "dashboard", name: "Dashboard", description: "", depends_on: [], core: true, enabled: true },
			{ key: "customers", name: "Customers", description: "", depends_on: [], core: false, enabled: true },
		])
		api.createBusiness.mockResolvedValue({
			business: { id: 7, name: "Gulf Haulage" },
			admin: { id: 9, name: "Owner", email: "owner@example.com" },
			password: "Xy7abcDEFgh2",
		})
		renderPage(<CreateBusinessPage />, { path: "/businesses/new", route: "/businesses/new" })
		await userEvent.click(await screen.findByRole("button", { name: "Continue" }))
		expect(screen.getByText("Business name is mandatory")).toBeInTheDocument()
		await userEvent.type(screen.getByLabelText(/Business name/), "Gulf Haulage")
		await userEvent.click(screen.getByRole("button", { name: "Continue" }))
		await userEvent.click(screen.getByRole("button", { name: "Continue" })) // contact (optional)
		expect(await screen.findByText("Customers")).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Continue" })) // modules
		await userEvent.click(screen.getByRole("button", { name: "Continue" }))
		expect(screen.getByText("Name is mandatory")).toBeInTheDocument()
		await userEvent.type(screen.getByLabelText(/^Name/), "Owner")
		await userEvent.type(screen.getByLabelText(/^Email/), "owner@example.com")
		await userEvent.click(screen.getByRole("button", { name: "Continue" }))
		expect(screen.getByText(/gulf-haulage/)).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Create business" }))
		expect(await screen.findByTestId("one-time-password")).toHaveTextContent("Xy7abcDEFgh2")
		expect(api.createBusiness).toHaveBeenCalledWith(
			expect.objectContaining({ name: "Gulf Haulage", code: "gulf-haulage", currency: "AED", modules: ["dashboard", "customers"], admin: { name: "Owner", email: "owner@example.com", phone: "" } }),
		)
	})
	it("keeps the form and shows the server's reason when creation fails", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		api.moduleCatalog.mockResolvedValue([])
		const { AxiosError, AxiosHeaders } = await import("axios")
		api.createBusiness.mockRejectedValue(
			new AxiosError("x", "409", undefined, undefined, { status: 409, statusText: "", headers: {}, config: { headers: new AxiosHeaders() }, data: { error: "A user with the email owner@example.com already exists" } }),
		)
		renderPage(<CreateBusinessPage />, { path: "/businesses/new", route: "/businesses/new" })
		await userEvent.type(await screen.findByLabelText(/Business name/), "Gulf Haulage")
		for (let i = 0; i < 3; i++) await userEvent.click(screen.getByRole("button", { name: "Continue" }))
		await userEvent.type(screen.getByLabelText(/^Name/), "Owner")
		await userEvent.type(screen.getByLabelText(/^Email/), "owner@example.com")
		await userEvent.click(screen.getByRole("button", { name: "Continue" }))
		await userEvent.click(screen.getByRole("button", { name: "Create business" }))
		expect(await screen.findByRole("alert")).toHaveTextContent("already exists")
		expect(screen.getByRole("button", { name: "Create business" })).toBeEnabled()
	})
})

const catalog = [
	{ key: "dashboard", name: "Dashboard", description: "", depends_on: [], core: true, enabled: true },
	{ key: "customers", name: "Customers", description: "", depends_on: [], core: false, enabled: true },
	{ key: "invoices", name: "Invoices", description: "", depends_on: ["customers"], core: false, enabled: true },
	{ key: "expenses", name: "Expenses", description: "", depends_on: [], core: false, enabled: true },
]

describe("modules tab", () => {
	it("saves the modules left on and says so", async () => {
		api.modules.mockResolvedValue(catalog)
		api.updateModules.mockImplementation(async (_id: number, enabled: string[]) => catalog.map((m) => ({ ...m, enabled: enabled.includes(m.key) })))
		renderPage(<ModulesTab businessId={7} />)
		const expenses = await screen.findByRole("checkbox", { name: /Expenses/ })
		expect(screen.getByRole("button", { name: "Save modules" })).toBeDisabled()
		await userEvent.click(expenses)
		await userEvent.click(screen.getByRole("button", { name: "Save modules" }))
		await waitFor(() => expect(api.updateModules).toHaveBeenCalledWith(7, ["dashboard", "customers", "invoices"]))
		expect(await screen.findByText("Modules saved")).toBeInTheDocument()
	})
	it("shows the server's refusal", async () => {
		api.modules.mockResolvedValue(catalog)
		api.updateModules.mockRejectedValue({ isAxiosError: true, response: { status: 400, data: { error: "Invoices needs Customers" } } })
		renderPage(<ModulesTab businessId={7} />)
		await userEvent.click(await screen.findByRole("checkbox", { name: /Expenses/ }))
		await userEvent.click(screen.getByRole("button", { name: "Save modules" }))
		expect(await screen.findByText("Invoices needs Customers")).toBeInTheDocument()
	})
})

describe("locale tab", () => {
	const detail = (invoices: number) =>
		({
			business: { id: 3, name: "B", code: "b", status: "active", currency: "AED", timezone: "Asia/Dubai" },
			stats: { invoices, expenses: 0, customers: 0, users: 1 },
			settings: {},
			modules: [],
		}) as unknown as BusinessDetail
	it("locks the currency once the business has invoices", async () => {
		api.session.mockResolvedValue({ admin, currencies })
		writeSession("t", 3600)
		renderPage(<LocaleTab detail={detail(2)} />)
		const currency = await screen.findByLabelText(/Currency/)
		expect(currency).toBeDisabled()
		expect(screen.getByText(/Locked: this business already has invoices/)).toBeInTheDocument()
	})
	it("changes the currency of an empty business", async () => {
		api.session.mockResolvedValue({ admin, currencies })
		api.updateLocale.mockResolvedValue({})
		writeSession("t", 3600)
		renderPage(<LocaleTab detail={detail(0)} />)
		const currency = await screen.findByLabelText(/Currency/)
		await waitFor(() => expect(screen.getByRole("option", { name: /SAR/ })).toBeInTheDocument())
		await userEvent.selectOptions(currency, "SAR")
		await userEvent.click(screen.getByRole("button", { name: "Save" }))
		await waitFor(() => expect(api.updateLocale).toHaveBeenCalledWith(3, { currency: "SAR", timezone: "Asia/Dubai" }))
		expect(await screen.findByText(/Saved\./)).toBeInTheDocument()
	})
})

const supportRow = (patch: Partial<SupportSession> = {}): SupportSession => ({
	id: 41, admin_id: 1, admin_email: "ops@cloudhouse.test", admin_name: "Ops", business_id: 7, business_name: "Gulf Haulage",
	target_user_id: 9, target_name: "Owner", target_email: "owner@gulf.test", target_role: "admin", mode: "read",
	reason: "Customer reported wrong totals", write_reason: "", code_expires_at: "2026-12-22T10:02:00Z", code_used_at: "2026-12-22T10:01:00Z",
	started_at: "2026-12-22T10:01:00Z", expires_at: "2026-12-22T11:01:00Z", ended_at: null, ended_by: "", ip: "", started_ip: "",
	created_at: "2026-12-22T10:00:00Z", state: "active", ...patch,
})

describe("login-as", () => {
	it("needs a reason, and for changes a second reason and the password", () => {
		const base = { targetUserId: "", mode: "read" as const, reason: "short", writeReason: "", password: "" }
		expect(Object.keys(loginAsProblems(base))).toEqual(["reason"])
		expect(loginAsProblems({ ...base, reason: "Checking invoice totals" })).toEqual({})
		expect(Object.keys(loginAsProblems({ ...base, reason: "Checking invoice totals", mode: "write" })).sort()).toEqual(["password", "writeReason"])
	})
	it("asks for a read-only code by default and shows it once with a warning", async () => {
		api.users.mockResolvedValue([{ id: 9, name: "Owner", email: "owner@gulf.test", phone: "", role: "admin", is_active: true, last_login_at: null, created_at: "" }])
		api.loginAs.mockResolvedValue({ session: supportRow({ state: "pending", started_at: null }), code: "ABCD2345", code_expires_at: new Date(Date.now() + 120_000).toISOString() })
		renderPage(<LoginAsDialog businessId={7} onClose={() => {}} />)
		await userEvent.click(await screen.findByRole("button", { name: "Get a one-time code" }))
		expect(await screen.findByText(/at least 10 characters/)).toBeInTheDocument()
		expect(api.loginAs).not.toHaveBeenCalled()
		await userEvent.type(screen.getByLabelText(/Reason/), "Customer reported wrong totals")
		await userEvent.click(screen.getByRole("button", { name: "Get a one-time code" }))
		await waitFor(() => expect(api.loginAs).toHaveBeenCalledWith(7, { target_user_id: undefined, mode: "read", reason: "Customer reported wrong totals", write_reason: undefined, password: undefined }))
		expect(await screen.findByLabelText("One-time code")).toHaveTextContent("ABCD2345")
		expect(screen.getByText(/Everything you do is recorded/)).toBeInTheDocument()
		expect(screen.getByRole("timer")).toHaveTextContent(/works once/)
	})
	it("shows the server's refusal and keeps the form", async () => {
		api.users.mockResolvedValue([{ id: 9, name: "Owner", email: "owner@gulf.test", phone: "", role: "admin", is_active: true, last_login_at: null, created_at: "" }])
		api.loginAs.mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { error: "Login-as is only possible for an active business" } } })
		renderPage(<LoginAsDialog businessId={7} onClose={() => {}} />)
		await userEvent.type(await screen.findByLabelText(/Reason/), "Customer reported wrong totals")
		await userEvent.click(screen.getByRole("button", { name: "Get a one-time code" }))
		expect(await screen.findByText("Login-as is only possible for an active business")).toBeInTheDocument()
		expect(screen.getByRole("button", { name: "Get a one-time code" })).toBeInTheDocument()
	})
	it("shows a banner while this admin has an open session, and ends it", async () => {
		api.session.mockResolvedValue({ admin, currencies })
		api.supportSessions.mockResolvedValue({ page: 1, limit: 10, total: 1, total_pages: 1, rows: [supportRow()] })
		api.endSupportSession.mockResolvedValue({})
		writeSession("t", 3600)
		renderPage(<SupportBanner />)
		const banner = await screen.findByRole("alert")
		expect(banner).toHaveTextContent(/SUPPORT SESSION ACTIVE.*acting as Owner.*Gulf Haulage.*read-only/)
		await userEvent.click(screen.getByRole("button", { name: "End now" }))
		await waitFor(() => expect(api.endSupportSession).toHaveBeenCalledWith(41))
	})
	it("shows nothing when there is no open session", async () => {
		api.session.mockResolvedValue({ admin, currencies })
		api.supportSessions.mockResolvedValue({ page: 1, limit: 10, total: 0, total_pages: 0, rows: [] })
		writeSession("t", 3600)
		renderPage(<SupportBanner />)
		await waitFor(() => expect(api.supportSessions).toHaveBeenCalled())
		expect(screen.queryByRole("alert")).not.toBeInTheDocument()
	})
	it("lists sessions with their outcome, and an empty state", async () => {
		api.supportSessions.mockResolvedValueOnce({ page: 1, limit: 25, total: 1, total_pages: 1, rows: [supportRow({ state: "ended", ended_at: "2026-12-22T10:30:00Z", ended_by: "business_user" })] })
		const { unmount } = renderPage(<SupportSessionsTable businessId={7} />)
		expect(await screen.findByText("Ended in the app")).toBeInTheDocument()
		expect(screen.queryByRole("button", { name: "End" })).not.toBeInTheDocument()
		unmount()
		api.supportSessions.mockResolvedValueOnce({ page: 1, limit: 25, total: 0, total_pages: 0, rows: [] })
		renderPage(<SupportSessionsTable businessId={7} />)
		expect(await screen.findByText("No support sessions yet")).toBeInTheDocument()
	})
})

const gulf = {
	id: 7, name: "Gulf Haulage", code: "gulf-haulage", status: "archived", status_reason: "Closed", status_changed_at: null, contact_name: "",
	contact_email: "", contact_phone: "", address: "", country: "AE", currency: "AED", timezone: "Asia/Dubai", logo_updated_at: null,
	deletion_requested_at: null, purge_after: null, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
} as unknown as Business

function exportRow(overrides: Partial<BusinessExport> = {}): BusinessExport {
	return {
		id: 3, business_id: 7, business_name: "Gulf Haulage", business_code: "gulf-haulage", status: "completed", reason: "Owner asked for a copy",
		requested_by_email: "ops@cloudhouse.test", size_bytes: 20480, sha256: "ab".repeat(32), error: "", attempts: 1, created_at: "2026-12-22T10:00:00Z",
		completed_at: "2026-12-22T10:01:00Z", expires_at: "2026-12-29T10:01:00Z", downloaded_at: null, download_count: 0, ...overrides,
	}
}

function deletionRow(overrides: Partial<BusinessDeletion> = {}): BusinessDeletion {
	return {
		id: 4, business_id: 7, deleted_business_id: 7, business_name: "Gulf Haulage", business_code: "gulf-haulage", status: "scheduled",
		reason: "Contract ended", export_id: 3, requested_by_email: "ops@cloudhouse.test", requested_at: "2026-12-22T10:00:00Z",
		purge_after: new Date(Date.now() + 29 * 86400_000).toISOString(), cancelled_by_email: "", cancelled_at: null, cancel_reason: "",
		confirmed_by_email: "", confirmed_at: null, attempts: 0, last_error: "", completed_at: null, counts: null, ...overrides,
	}
}

describe("export and deletion", () => {
	it("needs the typed code, the password and (to schedule) a reason", () => {
		expect(Object.keys(deletionProblems({ reason: "", password: "", confirm_code: "" }, "gulf-haulage", true)).sort()).toEqual(["confirm_code", "password", "reason"])
		expect(deletionProblems({ reason: "Closed down", password: "x", confirm_code: "GULF-HAULAGE " }, "gulf-haulage", true)).toEqual({})
		expect(deletionProblems({ password: "x", confirm_code: "gulf-haulage" }, "gulf-haulage", false)).toEqual({})
	})
	it("can be confirmed only after the waiting period", () => {
		expect(confirmable(deletionRow())).toBe(false)
		expect(confirmable(deletionRow({ purge_after: "2026-01-01T00:00:00Z" }))).toBe(true)
		expect(confirmable(deletionRow({ status: "confirmed", purge_after: "2026-01-01T00:00:00Z" }))).toBe(false)
	})
	it("refuses to schedule a deletion for a business that is not archived, or without an export", async () => {
		api.exports.mockResolvedValue([])
		api.deletions.mockResolvedValue([])
		renderPage(<DangerTab business={{ ...gulf, status: "active" }} />)
		expect(await screen.findByText(/Only an archived business can be deleted/)).toBeInTheDocument()
		expect(screen.getByRole("button", { name: "Schedule permanent deletion" })).toBeDisabled()
		expect(screen.getByText("No exports yet")).toBeInTheDocument()
	})
	it("schedules a deletion with the code and the password, and downloads through the API", async () => {
		api.exports.mockResolvedValue([exportRow()])
		api.deletions.mockResolvedValue([])
		api.requestDeletion.mockResolvedValue(deletionRow())
		api.downloadExport.mockResolvedValue({ blob: new Blob(["zip"]), fileName: "cloudhouse-gulf-haulage-export-3.zip" })
		URL.createObjectURL = vi.fn(() => "blob:export")
		URL.revokeObjectURL = vi.fn()
		renderPage(<DangerTab business={gulf} />)
		await userEvent.click(await screen.findByRole("button", { name: "Download" }))
		await waitFor(() => expect(api.downloadExport).toHaveBeenCalledWith(3))
		await userEvent.click(screen.getByRole("button", { name: "Schedule permanent deletion" }))
		await userEvent.click(screen.getByRole("button", { name: "Schedule deletion" }))
		expect(await screen.findByText("Type gulf-haulage to confirm")).toBeInTheDocument()
		expect(api.requestDeletion).not.toHaveBeenCalled()
		await userEvent.type(screen.getByLabelText(/^Reason/), "Contract ended")
		await userEvent.type(screen.getByLabelText(/Type the business code/), "gulf-haulage")
		await userEvent.type(screen.getByLabelText(/Your password/), "secret-pass")
		await userEvent.click(screen.getByRole("button", { name: "Schedule deletion" }))
		await waitFor(() => expect(api.requestDeletion).toHaveBeenCalledWith(7, { reason: "Contract ended", password: "secret-pass", confirm_code: "gulf-haulage" }))
		expect(await screen.findByText(/Deletion scheduled/)).toBeInTheDocument()
	})
	it("shows a scheduled deletion with its date, can cancel it, and cannot confirm it early", async () => {
		api.exports.mockResolvedValue([exportRow()])
		api.deletions.mockResolvedValue([deletionRow()])
		api.cancelDeletion.mockResolvedValue(deletionRow({ status: "cancelled" }))
		renderPage(<DangerTab business={{ ...gulf, deletion_requested_at: "2026-12-22T10:00:00Z" }} />)
		expect(await screen.findByText(/Scheduled for deletion/)).toBeInTheDocument()
		expect(screen.getByRole("button", { name: "Confirm permanent deletion" })).toBeDisabled()
		await userEvent.click(screen.getByRole("button", { name: "Cancel deletion" }))
		await userEvent.type(screen.getByLabelText(/Reason/), "Owner is coming back")
		await userEvent.click(screen.getAllByRole("button", { name: "Cancel deletion" }).at(-1)!)
		await waitFor(() => expect(api.cancelDeletion).toHaveBeenCalledWith(7, "Owner is coming back"))
	})
	it("shows the server's refusal when confirming and clears the password", async () => {
		api.exports.mockResolvedValue([exportRow()])
		api.deletions.mockResolvedValue([deletionRow({ purge_after: "2026-01-01T00:00:00Z" })])
		api.confirmDeletion.mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { error: "Make a new export and download it first" } } })
		renderPage(<DangerTab business={gulf} />)
		await userEvent.click(await screen.findByRole("button", { name: "Confirm permanent deletion" }))
		await userEvent.type(screen.getByLabelText(/Type the business code/), "gulf-haulage")
		await userEvent.type(screen.getByLabelText(/Your password/), "secret-pass")
		await userEvent.click(screen.getByRole("button", { name: "Delete permanently" }))
		expect(await screen.findByText("Make a new export and download it first")).toBeInTheDocument()
		expect(screen.getByLabelText(/Your password/)).toHaveValue("")
		expect(api.confirmDeletion).toHaveBeenCalledWith(7, { password: "secret-pass", confirm_code: "gulf-haulage" })
	})
})

const basicPlan = {
	id: 2, name: "Basic", description: "", price: 199, currency: "AED", cycle: "monthly" as const, trial_days: 14, grace_days: 7, max_staff: 2,
	modules: ["dashboard", "customers", "invoices"], is_active: true, created_at: "", updated_at: "",
}

function overview(overrides: Partial<BillingOverview> = {}): BillingOverview {
	return { subscription: null, plan: null, history: [], charges: [], payments: [], active_users: 2, effective_modules: ["dashboard"], ...overrides }
}

describe("billing", () => {
	it("checks plans before saving", () => {
		const base = { name: "Basic", description: "", price: "199.00", currency: "AED", cycle: "monthly" as const, trial_days: 14, grace_days: 7, max_staff: null, modules: [], is_active: true }
		expect(planProblems(base)).toEqual({})
		expect(Object.keys(planProblems({ ...base, name: "B", price: "1.234", max_staff: 0, grace_days: 91 })).sort()).toEqual(["grace_days", "max_staff", "name", "price"])
	})
	it("hides plans while the API has billing off", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		renderPage(<PlansPage />)
		expect(await screen.findByText("Billing is turned off")).toBeInTheDocument()
		expect(api.plans).not.toHaveBeenCalled()
	})
	it("lists plans while billing is on", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies, features: { billing: true } })
		api.plans.mockResolvedValue([basicPlan])
		renderPage(<PlansPage />)
		expect(await screen.findByText("Basic")).toBeInTheDocument()
		expect(screen.getByText("AED 199.00 / month")).toBeInTheDocument()
	})
	it("shows a business without a subscription as not limited", async () => {
		api.billing.mockResolvedValue(overview())
		renderPage(<BillingTab businessId={7} />)
		expect(await screen.findByText("No subscription")).toBeInTheDocument()
		expect(screen.getByText(/no payment provider/)).toBeInTheDocument()
		expect(screen.getByRole("button", { name: "Assign a plan" })).toBeInTheDocument()
	})
	it("shows every subscription state", async () => {
		for (const [status, text] of [
			["past_due", /Payment is overdue/],
			["suspended", /Nobody in this business can sign in/],
		] as const) {
			api.billing.mockResolvedValue(
				overview({
					plan: basicPlan,
					subscription: { id: 1, business_id: 7, plan_id: 2, status, price: 199, currency: "AED", cycle: "monthly", starts_on: "2026-12-01", period_end: "2027-01-01", grace_days: 7, status_reason: "", notes: "" },
				}),
			)
			const { unmount } = renderPage(<BillingTab businessId={7} />)
			expect(await screen.findByText(text)).toBeInTheDocument()
			expect(screen.getByText("2 of 2")).toBeInTheDocument()
			unmount()
		}
	})
	it("records only what is still due, without card details", async () => {
		const charge: Charge = { id: 5, description: "March", amount: 199, paid_amount: 99, currency: "AED", due_on: "2026-03-01", status: "due", created_by_email: "", created_at: "" }
		api.recordPayment.mockResolvedValue(overview())
		const onSaved = vi.fn()
		renderPage(<PaymentDialog businessId={7} charge={charge} onClose={() => {}} onSaved={onSaved} />)
		expect(screen.getByText(/Nothing is charged to anyone/)).toBeInTheDocument()
		const amount = screen.getByLabelText(/Amount \(AED\)/)
		expect(amount).toHaveValue("100.00")
		await userEvent.clear(amount)
		await userEvent.type(amount, "150")
		await userEvent.click(screen.getByRole("button", { name: "Record payment" }))
		expect(await screen.findByText("At most 100.00")).toBeInTheDocument()
		expect(api.recordPayment).not.toHaveBeenCalled()
		await userEvent.clear(amount)
		await userEvent.type(amount, "100")
		await userEvent.click(screen.getByRole("button", { name: "Record payment" }))
		await waitFor(() => expect(api.recordPayment).toHaveBeenCalledWith(7, 5, expect.objectContaining({ amount: "100", mode: "bank_transfer" })))
		expect(onSaved).toHaveBeenCalled()
	})
})

describe("audit fixes", () => {
	it("keeps a busy button disabled even when the caller passes disabled={false}", () => {
		render(
			<Button busy disabled={false}>
				Save
			</Button>,
		)
		expect(screen.getByRole("button", { name: /save/i })).toBeDisabled()
	})

	it("shows a DATE column as its own calendar day and reads any UTC offset", () => {
		const day = formatDate("2026-03-01T00:00:00Z")
		expect(day).toBe(new Date(2026, 2, 1).toLocaleDateString(undefined, { dateStyle: "medium" }))
		expect(formatDateTime("2026-03-01T10:00:00-05:00")).not.toBe("—")
		expect(formatDateTime("2026-03-01T10:00:00+04:00")).not.toBe("—")
		expect(formatDateTime("2026-03-01T10:00:00")).not.toBe("—")
	})
})

describe("console frame (shared CloudHouse console kit)", () => {
	const dashboard = {
		businesses: { total: 12, by_status: { active: 11, suspended: 1, archived: 0 } },
		totals: { new_businesses_30d: 2, users: 40, active_users: 37, signed_in_30d: 20, invoices: 300, invoices_30d: 25, customers: 90, expenses: 50 },
		recent_businesses: [],
		suspended_businesses: [],
		recent_activity: [],
	}
	const signedIn = (billing: boolean) => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies, features: { billing } })
		api.supportSessions.mockResolvedValue({ page: 1, limit: 10, total: 0, total_pages: 0, rows: [] })
		api.dashboard.mockResolvedValue(dashboard)
	}

	it("shows the sidebar groups, the page title and the summary cards", async () => {
		signedIn(false)
		renderPage(<Shell />, { path: "/frame", route: "/frame" })
		expect(await screen.findByText("Main Navigation")).toBeInTheDocument()
		expect(screen.getByText("Audit")).toBeInTheDocument()
		expect(screen.getByText("Quick Actions")).toBeInTheDocument()
		expect(screen.getByRole("heading", { level: 1, name: "Businesses" })).toBeInTheDocument()
		expect(await screen.findByText("12")).toBeInTheDocument()
		expect(screen.getByText("11")).toBeInTheDocument()
		expect(screen.getByText("Active users")).toBeInTheDocument()
		// billing is off: no Plans link and no plans card
		expect(screen.queryByRole("button", { name: /plans/i })).not.toBeInTheDocument()
		expect(api.plans).not.toHaveBeenCalled()
	})

	it("lists Plans and counts them while billing is on", async () => {
		signedIn(true)
		api.plans.mockResolvedValue([{ id: 1 }, { id: 2 }, { id: 3 }])
		renderPage(<Shell />, { path: "/frame", route: "/frame" })
		expect(await screen.findByRole("button", { name: /plans/i })).toBeInTheDocument()
		expect(await screen.findByText("3")).toBeInTheDocument()
	})
})

describe("businesses table", () => {
	const row = (patch: Partial<Business> = {}) => ({
		id: 7,
		name: "Gulf Haulage LLC",
		code: "gulf-haulage",
		status: "active",
		status_reason: "",
		status_changed_at: null,
		contact_name: "Sara",
		contact_email: "",
		contact_phone: "",
		address: "",
		country: "AE",
		currency: "AED",
		timezone: "Asia/Dubai",
		logo_updated_at: null,
		deletion_requested_at: null,
		purge_after: null,
		created_at: "2026-12-01T00:00:00Z",
		updated_at: "2026-12-01T00:00:00Z",
		user_count: 3,
		invoice_count: 12,
		last_login_at: null,
		...patch,
	})

	it("lists the businesses and suspends one from its switch, with a reason", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		api.businesses.mockResolvedValue({ page: 1, limit: 20, total: 1, total_pages: 1, rows: [row()] })
		api.lifecycle.mockResolvedValue({})
		renderPage(<BusinessesPage />, { path: "/list", route: "/list" })
		expect(await screen.findByText("Gulf Haulage LLC")).toBeInTheDocument()
		expect(screen.getByText("gulf-haulage")).toBeInTheDocument()
		expect(screen.getByText("3 users")).toBeInTheDocument()
		await userEvent.click(screen.getByRole("checkbox", { name: "Suspend Gulf Haulage LLC" }))
		expect(await screen.findByRole("dialog", { name: "Suspend Gulf Haulage LLC" })).toBeInTheDocument()
		await userEvent.type(screen.getByLabelText(/Reason/), "  Unpaid for two months  ")
		await userEvent.click(screen.getByRole("button", { name: "Suspend" }))
		await waitFor(() => expect(api.lifecycle).toHaveBeenCalledWith(7, "suspend", "Unpaid for two months"))
	})

	it("cannot switch an archived business from the list", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		api.businesses.mockResolvedValue({ page: 1, limit: 20, total: 1, total_pages: 1, rows: [row({ status: "archived" })] })
		renderPage(<BusinessesPage />, { path: "/list", route: "/list" })
		expect(await screen.findByRole("checkbox", { name: "Suspend Gulf Haulage LLC" })).toBeDisabled()
	})
})
