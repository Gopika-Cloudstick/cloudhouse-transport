import { StrictMode } from "react"
import { describe, expect, it, vi, beforeEach } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { render } from "@testing-library/react"
import { renderPage } from "./render"
import { resetToasts } from "../ui/toast"
import { LoginPage } from "../pages/LoginPage"
import { BusinessWizard } from "../pages/business/BusinessWizard"
import { RequireAuth } from "../auth/RequireAuth"
import { ConfirmWithReason } from "../ui/Dialogs"
import type { BusinessDetail, SupportSession } from "../api/types"
import { LoginAsDialog } from "../pages/support/LoginAsDialog"
import { launchSrc } from "../pages/support/launch"
import { SupportBanner, SupportSessionsTable } from "../pages/support/SupportSessions"
import { writeSession } from "../auth/storage"
import { DangerTab, confirmable, deletionProblems } from "../pages/business/DangerTab"
import type { Business, BusinessDeletion, BusinessExport, BillingOverview, Charge } from "../api/types"
import { BillingTab, PaymentDialog } from "../pages/billing/BillingTab"
import { Button } from "../ui/Form"
import { formatDate, formatDateTime } from "../ui/Status"
import { Shell } from "../layout/Shell"
import { BusinessesPage } from "../pages/BusinessesPage"
import { ActivityPage, detailSummary } from "../pages/ActivityPage"
import { FeaturesDialog } from "../pages/business/FeaturesDialog"
import { OverviewTab } from "../pages/business/OverviewTab"
import { UsersTab } from "../pages/business/UsersTab"
import { within } from "@testing-library/react"

const api = vi.hoisted(() => ({
	login: vi.fn(),
	session: vi.fn(),
	moduleCatalog: vi.fn(),
	createBusiness: vi.fn(),
	modules: vi.fn(),
	updateModules: vi.fn(),
	updateLocale: vi.fn(),
	users: vi.fn(),
	createUser: vi.fn(),
	setUserStatus: vi.fn(),
	resetPassword: vi.fn(),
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
	uploadLogo: vi.fn(),
	saveBrand: vi.fn(),
	removeLogo: vi.fn(),
	logoBlob: vi.fn(),
	billing: vi.fn(),
	saveSubscription: vi.fn(),
	setSubscriptionStatus: vi.fn(),
	createCharge: vi.fn(),
	cancelCharge: vi.fn(),
	recordPayment: vi.fn(),
	dashboard: vi.fn(),
	businesses: vi.fn(),
	lifecycle: vi.fn(),
	updateBusiness: vi.fn(),
	business: vi.fn(),
	audit: vi.fn(),
	auditActions: vi.fn(),
	demoSettings: vi.fn(),
	saveDemoSettings: vi.fn(),
	devtoolsPin: vi.fn(),
	saveDevtoolsPin: vi.fn(),
	rebuildTargets: vi.fn(),
	rebuildBusiness: vi.fn(),
	extendDemo: vi.fn(),
	convertDemo: vi.fn(),
}))
vi.mock("../api/platform", () => ({ platformApi: api }))

/** jsdom loads no images: the kit's logo picker waits for one, so pictures "load" at this size. */
function stubImages(width: number, height: number) {
	URL.createObjectURL = vi.fn(() => "blob:logo")
	URL.revokeObjectURL = vi.fn()
	class LoadedImage {
		naturalWidth = width
		naturalHeight = height
		onload: (() => void) | null = null
		onerror: (() => void) | null = null
		set src(_: string) {
			setTimeout(() => this.onload?.(), 0)
		}
	}
	vi.stubGlobal("Image", LoadedImage)
}

const admin = { id: 1, name: "Ops", email: "ops@cloudhouse.test", is_active: true, last_login_at: null, created_at: "2026-12-22T10:00:00Z" }
const currencies = [
	{ code: "AED", symbol: "AED", name: "UAE Dirham", minor_name: "fils", decimals: 2 },
	{ code: "SAR", symbol: "SAR", name: "Saudi Riyal", minor_name: "halala", decimals: 2 },
]

beforeEach(() => {
	Object.values(api).forEach((fn) => fn.mockReset())
	resetToasts()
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

const wizardDetail = (invoices: number) =>
	({
		business: { id: 7, name: "Gulf Haulage", code: "gulf-haulage", status: "active", currency: "AED", timezone: "Asia/Dubai", country: "AE", contact_name: "", contact_email: "", contact_phone: "", address: "" },
		stats: { invoices, expenses: 0, customers: 0, users: 1 },
		settings: { tax_label: "VAT", tax_id_label: "TRN", invoice_prefix: "INV" },
		modules: [{ key: "dashboard", name: "Dashboard", description: "", depends_on: [], core: true, enabled: true }],
	}) as unknown as BusinessDetail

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
			staff: { id: 9, name: "Owner", email: "owner@example.com" },
			password: "Xy7abcDEFgh2",
		})
		const onOpen = vi.fn()
		renderPage(<BusinessWizard detail={null} onClose={() => {}} onOpenBusiness={onOpen} />)
		expect(screen.getByRole("heading", { name: "New business" })).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Next" }))
		expect(screen.getByText("Business name is mandatory")).toBeInTheDocument()
		// the first field in red is brought into view with the cursor in it
		await waitFor(() => expect(screen.getByLabelText(/Business name/)).toHaveFocus())
		// in create mode a step not reached yet cannot be jumped to
		expect(screen.getByRole("button", { name: /Review/ })).toBeDisabled()
		await userEvent.type(screen.getByLabelText(/Business name/), "Gulf Haulage")
		await userEvent.click(screen.getByRole("button", { name: "Next" }))
		await userEvent.click(screen.getByRole("button", { name: "Next" })) // branding (optional)
		expect(await screen.findByText("Customers")).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Next" })) // modules
		await userEvent.click(screen.getByRole("button", { name: "Next" }))
		expect(screen.getByText("Name is mandatory")).toBeInTheDocument()
		await userEvent.type(screen.getByLabelText(/^Name/), "Owner")
		await userEvent.type(screen.getByLabelText(/^Email/), "owner@example.com")
		await userEvent.click(screen.getByRole("button", { name: "Next" }))
		expect(screen.getByText(/gulf-haulage/)).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Create business" }))
		expect(await screen.findByTestId("one-time-password")).toHaveTextContent("Xy7abcDEFgh2")
		expect(api.createBusiness).toHaveBeenCalledWith(
			expect.objectContaining({ name: "Gulf Haulage", code: "gulf-haulage", currency: "AED", modules: ["dashboard", "customers"], staff: { name: "Owner", email: "owner@example.com", phone: "" } }),
		)
		await userEvent.click(screen.getByRole("button", { name: "Open the business" }))
		expect(onOpen).toHaveBeenCalledWith(7)
	})
	it("uploads the logo picked on the Branding step once the business exists", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		api.moduleCatalog.mockResolvedValue([])
		api.createBusiness.mockResolvedValue({ business: { id: 7, name: "Gulf Haulage" }, staff: { id: 9, name: "Owner", email: "owner@example.com" }, password: "Xy7abcDEFgh2" })
		api.uploadLogo.mockResolvedValue({})
		renderPage(<BusinessWizard detail={null} onClose={() => {}} onOpenBusiness={() => {}} />)
		await userEvent.type(screen.getByLabelText(/Business name/), "Gulf Haulage")
		await userEvent.type(screen.getByLabelText(/Short name/), "GULF HAUL")
		await userEvent.click(screen.getByRole("button", { name: "Next" }))
		stubImages(320, 100)
		const logo = new File(["png"], "logo.png", { type: "image/png" })
		await userEvent.upload(screen.getByLabelText("Upload"), logo)
		// the kit's editor shows the picked logo and makes a wide logo's header stacked
		expect(await screen.findByText("logo.png")).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Next" })) // modules
		await userEvent.click(screen.getByRole("button", { name: "Next" }))
		await userEvent.type(screen.getByLabelText(/^Name/), "Owner")
		await userEvent.type(screen.getByLabelText(/^Email/), "owner@example.com")
		await userEvent.click(screen.getByRole("button", { name: "Next" }))
		expect(screen.getByText("logo.png")).toBeInTheDocument()
		expect(screen.getByText("GULF HAUL")).toBeInTheDocument()
		// POS's Review step: what creating does, and an optional reason for the audit log
		expect(screen.getByText(/all in one go/)).toBeInTheDocument()
		expect(screen.getByText("Reason (optional)")).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Create business" }))
		expect(await screen.findByTestId("one-time-password")).toBeInTheDocument()
		expect(api.uploadLogo).toHaveBeenCalledWith(7, logo)
		// the default colours are not stored (the app keeps its own); the short name and the wide-logo header are
		const brand = api.createBusiness.mock.calls[0][0].brand
		expect(brand).toMatchObject({ color: "", short_name: "GULF HAUL", font_family: "arimo", font_scale: "default", logo_display: "transparent" })
		expect(JSON.parse(brand.header_layout)).toMatchObject({ logoShape: "wide", tree: { dir: "col", children: ["logo", "title", "sub"] } })
	})
	it("refuses a logo over 1 MB on the Branding step and lets it be removed", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		api.moduleCatalog.mockResolvedValue([])
		renderPage(<BusinessWizard detail={null} onClose={() => {}} onOpenBusiness={() => {}} />)
		await userEvent.type(screen.getByLabelText(/Business name/), "Gulf Haulage")
		await userEvent.click(screen.getByRole("button", { name: "Next" }))
		stubImages(100, 100)
		await userEvent.upload(screen.getByLabelText("Upload"), new File([new Uint8Array(1024 * 1024 + 1)], "big.png", { type: "image/png" }))
		expect(await screen.findByText("big.png")).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Next" }))
		expect(screen.getByText(/The logo can be up to 1 MB/)).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Remove logo" }))
		expect(screen.getByText("No logo")).toBeInTheDocument()
		// the message was about that file, so it goes with it
		expect(screen.queryByText(/The logo can be up to 1 MB/)).not.toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Next" }))
		expect(screen.getByRole("heading", { name: "New business" })).toBeInTheDocument()
		expect(screen.queryByText(/The logo can be up to 1 MB/)).not.toBeInTheDocument()
	})
	it("saves a changed primary colour with the colours the preview shows", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		api.moduleCatalog.mockResolvedValue([])
		api.saveBrand.mockResolvedValue({})
		const detail = {
			business: { id: 5, name: "Gulf Haulage", code: "gulf", status: "active", contact_name: "", contact_email: "", contact_phone: "", address: "", country: "AE", currency: "AED", timezone: "Asia/Dubai", logo_updated_at: null, brand: { color: "#1d4ed8", font_family: "serif" } },
			settings: { tax_label: "VAT", tax_id_label: "TRN", invoice_prefix: "INV" },
			stats: { invoices: 0, expenses: 0 },
			modules: [],
		} as unknown as BusinessDetail
		renderPage(<BusinessWizard detail={detail} openAt="review" onClose={() => {}} onOpenBusiness={() => {}} />)
		expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled()
		expect(screen.getByText(/Nothing has been changed yet/)).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: /Branding/ }))
		await userEvent.click(screen.getByRole("button", { name: "Comfortable" }))
		await userEvent.click(screen.getByRole("button", { name: /Review/ }))
		expect(screen.getByText("serif · comfortable")).toBeInTheDocument()
		expect(screen.getByText(/Only the marked rows will be written/)).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Save changes" }))
		await waitFor(() => expect(api.saveBrand).toHaveBeenCalled())
		const [id, brand] = api.saveBrand.mock.calls[0]
		expect(id).toBe(5)
		// the saved colour and font are kept, the classic header stays classic, and the resolved colours are filled
		expect(brand).toMatchObject({ color: "#1d4ed8", font_family: "serif", font_scale: "comfortable", header_layout: "" })
		expect(brand.resolved.brand).toMatch(/^#[0-9a-f]{6}$/)
		expect(brand.resolved.nav).toMatch(/^#[0-9a-f]{6}$/)
	})
	it("keeps the form and shows the server's reason when creation fails", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		api.moduleCatalog.mockResolvedValue([])
		const { AxiosError, AxiosHeaders } = await import("axios")
		api.createBusiness.mockRejectedValue(
			new AxiosError("x", "409", undefined, undefined, { status: 409, statusText: "", headers: {}, config: { headers: new AxiosHeaders() }, data: { error: "A user with the email owner@example.com already exists" } }),
		)
		renderPage(<BusinessWizard detail={null} onClose={() => {}} onOpenBusiness={() => {}} />)
		await userEvent.type(screen.getByLabelText(/Business name/), "Gulf Haulage")
		for (let i = 0; i < 3; i++) await userEvent.click(screen.getByRole("button", { name: "Next" }))
		await userEvent.type(screen.getByLabelText(/^Name/), "Owner")
		await userEvent.type(screen.getByLabelText(/^Email/), "owner@example.com")
		await userEvent.click(screen.getByRole("button", { name: "Next" }))
		await userEvent.click(screen.getByRole("button", { name: "Create business" }))
		expect(await screen.findByText(/already exists/)).toBeInTheDocument()
		expect(screen.getByRole("button", { name: "Create business" })).toBeEnabled()
	})
	it("locks the currency once the business has invoices", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		api.moduleCatalog.mockResolvedValue([])
		renderPage(<BusinessWizard detail={wizardDetail(2)} onClose={() => {}} onOpenBusiness={() => {}} />)
		expect(screen.getByRole("button", { name: "Currency" })).toBeDisabled()
		expect(screen.getByText(/Locked: this business already has invoices/)).toBeInTheDocument()
	})
	it("keeps Save off while nothing has changed", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		api.moduleCatalog.mockResolvedValue([{ key: "dashboard", name: "Dashboard", description: "", depends_on: [], core: true, enabled: true }])
		renderPage(<BusinessWizard detail={wizardDetail(0)} onClose={() => {}} onOpenBusiness={() => {}} />)
		expect(screen.getByRole("heading", { name: /^Edit — / })).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: /Review/ }))
		expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled()
	})
	it("edits a business: saves only what changed", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		api.moduleCatalog.mockResolvedValue([{ key: "dashboard", name: "Dashboard", description: "", depends_on: [], core: true, enabled: true }])
		api.updateBusiness.mockResolvedValue({})
		const onSaved = vi.fn()
		const onClose = vi.fn()
		renderPage(<BusinessWizard detail={wizardDetail(0)} onClose={onClose} onOpenBusiness={() => {}} onSaved={onSaved} />)
		expect(screen.getByRole("heading", { name: /^Edit / })).toBeInTheDocument()
		expect(screen.getByLabelText("Code")).toBeDisabled()
		const name = screen.getByLabelText(/Business name/)
		await userEvent.clear(name)
		await userEvent.type(name, "Gulf Haulage LLC")
		// editing: every step is reachable at once
		await userEvent.click(screen.getByRole("button", { name: /Review/ }))
		await userEvent.click(screen.getByRole("button", { name: "Save changes" }))
		await waitFor(() => expect(onSaved).toHaveBeenCalledWith("Business details saved"))
		expect(api.updateBusiness).toHaveBeenCalledWith(7, expect.objectContaining({ name: "Gulf Haulage LLC" }))
		expect(api.updateLocale).not.toHaveBeenCalled()
		expect(api.updateModules).not.toHaveBeenCalled()
		expect(onClose).toHaveBeenCalled()
	})
})


const supportRow = (patch: Partial<SupportSession> = {}): SupportSession => ({
	id: 41, admin_id: 1, admin_email: "ops@cloudhouse.test", admin_name: "Ops", business_id: 7, business_name: "Gulf Haulage",
	target_user_id: 9, target_name: "Owner", target_email: "owner@gulf.test", target_role: "mechanic", mode: "read",
	reason: "Customer reported wrong totals", write_reason: "", code_expires_at: "2026-12-22T10:02:00Z", code_used_at: "2026-12-22T10:01:00Z",
	started_at: "2026-12-22T10:01:00Z", expires_at: "2026-12-22T11:01:00Z", ended_at: null, ended_by: "", ip: "", started_ip: "",
	created_at: "2026-12-22T10:00:00Z", state: "active", ...patch,
})

describe("login-as", () => {
	const member = (id: number, name: string, role: string, is_active = true) => ({ id, name, email: `${name.toLowerCase().replace(/ /g, ".")}@gulf.test`, phone: "", role, is_active, last_login_at: null, created_at: "" })
	it("is POS's window: one Login as per person, nothing else to fill in, then the code for the app", async () => {
		api.users.mockResolvedValue([member(10, "Test Staff", "mechanic"), member(11, "Gone Staff", "mechanic", false), member(9, "Owner", "mechanic")])
		api.loginAs.mockResolvedValue({ session: supportRow({ state: "pending", started_at: null }), code: "ABCD2345", code_expires_at: new Date(Date.now() + 120_000).toISOString() })
		renderPage(<LoginAsDialog businessId={7} businessName="Gulf Haulage LLC" launchUrl="" onClose={() => {}} />)
		expect(screen.getByRole("heading", { name: "Login as — Gulf Haulage LLC" })).toBeInTheDocument()
		const buttons = await screen.findAllByRole("button", { name: "Login as" })
		// everyone is Staff, listed by name with no admin chip; a deactivated person cannot be picked
		expect(screen.getAllByText(/@gulf\.test/).map((el) => el.textContent)).toEqual(["gone.staff@gulf.test · Staff", "owner@gulf.test · Staff", "test.staff@gulf.test · Staff"])
		expect(screen.queryByText(/admin/i)).not.toBeInTheDocument()
		expect(buttons[0]).toBeDisabled()
		// no access switch, reason or code button: only Close in the footer
		expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
		expect(screen.queryByText(/Read-only \(recommended\)/)).not.toBeInTheDocument()
		expect(screen.queryByRole("button", { name: /one-time code/i })).not.toBeInTheDocument()
		await userEvent.click(buttons[2]!)
		await waitFor(() => expect(api.loginAs).toHaveBeenCalledWith(7, { target_user_id: 10, mode: "read", reason: "" }))
		expect(await screen.findByLabelText("One-time code")).toHaveTextContent("ABCD2345")
		expect(screen.getByRole("timer")).toHaveTextContent(/works once/)
		expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument()
	})
	const launchWith = async (appType: "mobile" | "web", url: string, reachableApp = true) => {
		api.users.mockResolvedValue([member(9, "Owner", "mechanic")])
		api.loginAs.mockResolvedValue({ session: supportRow({ state: "pending", started_at: null }), code: "ABCD2345", code_expires_at: new Date(Date.now() + 120_000).toISOString() })
		api.endSupportSession.mockResolvedValue({})
		const win = { location: { href: "" }, close: vi.fn(), focus: vi.fn(), closed: false, opener: {} }
		const open = vi.spyOn(window, "open").mockReturnValue(win as unknown as Window)
		vi.stubGlobal("fetch", vi.fn(() => (reachableApp ? Promise.resolve({}) : Promise.reject(new TypeError("refused")))))
		const onClose = vi.fn()
		renderPage(<LoginAsDialog businessId={7} businessName="Gulf Haulage LLC" appType={appType} launchUrl={url} onClose={onClose} />)
		await userEvent.click(await screen.findByRole("button", { name: "Login as" }))
		return { win, open, onClose }
	}
	it("a mobile business opens the real app in its own phone-sized window, signed in with the code, and closes the dialog", async () => {
		const { win, open, onClose } = await launchWith("mobile", "http://localhost:8081")
		await waitFor(() => expect(win.location.href).toBe("http://localhost:8081/#support_code=ABCD2345"))
		expect(open).toHaveBeenCalledWith("about:blank", "ch-support-7", expect.stringContaining("width=470"))
		await waitFor(() => expect(onClose).toHaveBeenCalled())
		// no extra message, and the code is never shown on the console
		expect(screen.queryByLabelText("One-time code")).not.toBeInTheDocument()
	})
	it("a website business opens its website in a new tab, signed in with the code", async () => {
		const { win, open, onClose } = await launchWith("web", "https://seamens.example.com")
		await waitFor(() => expect(win.location.href).toBe("https://seamens.example.com/support-login#support_code=ABCD2345"))
		expect(open).toHaveBeenCalledWith("about:blank", "ch-support-7", undefined)
		await waitFor(() => expect(onClose).toHaveBeenCalled())
	})
	it("ends the support session when the opened window is closed", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true })
		const { win } = await launchWith("web", "https://seamens.example.com")
		await waitFor(() => expect(win.location.href).toContain("support_code"))
		win.closed = true
		await vi.advanceTimersByTimeAsync(1500)
		expect(api.endSupportSession).toHaveBeenCalledWith(41)
		vi.useRealTimers()
	})
	it("when the app is not running, says so and makes no code", async () => {
		const { win } = await launchWith("mobile", "http://localhost:8081", false)
		expect(await screen.findByText(/is not running at http:\/\/localhost:8081/)).toBeInTheDocument()
		expect(win.close).toHaveBeenCalled()
		expect(api.loginAs).not.toHaveBeenCalled()
		expect(screen.queryByLabelText("One-time code")).not.toBeInTheDocument()
		expect(screen.getByRole("button", { name: "Login as" })).toBeEnabled()
	})
	it("builds the preview address with the code in the fragment, never in the query", () => {
		expect(launchSrc("https://app.example.com/", "A B/C")).toBe("https://app.example.com/#support_code=A%20B%2FC")
	})
	it("shows the server's refusal and keeps the list", async () => {
		api.users.mockResolvedValue([member(9, "Owner", "mechanic")])
		api.loginAs.mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { error: "Login-as is only possible for an active business" } } })
		renderPage(<LoginAsDialog businessId={7} launchUrl="" onClose={() => {}} />)
		await userEvent.click(await screen.findByRole("button", { name: "Login as" }))
		expect(await screen.findByText("Login-as is only possible for an active business")).toBeInTheDocument()
		expect(screen.getByRole("button", { name: "Login as" })).toBeEnabled()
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
	it("leaves the business's page once the deletion is confirmed, as POS does after a delete", async () => {
		api.exports.mockResolvedValue([exportRow()])
		api.deletions.mockResolvedValue([deletionRow({ purge_after: "2026-01-01T00:00:00Z" })])
		api.confirmDeletion.mockResolvedValue(deletionRow({ status: "confirmed" }))
		const onDeleted = vi.fn()
		renderPage(<DangerTab business={gulf} onDeleted={onDeleted} />)
		await userEvent.click(await screen.findByRole("button", { name: "Confirm permanent deletion" }))
		await userEvent.type(screen.getByLabelText(/Type the business code/), "gulf-haulage")
		await userEvent.type(screen.getByLabelText(/Your password/), "secret-pass")
		await userEvent.click(screen.getByRole("button", { name: "Delete permanently" }))
		await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
		// the business's own data is not asked for again: the worker is deleting it
		expect(api.deletions).toHaveBeenCalledTimes(1)
		expect(api.exports).toHaveBeenCalledTimes(1)
	})
})

function overview(overrides: Partial<BillingOverview> = {}): BillingOverview {
	return { subscription: null, history: [], charges: [], payments: [], ...overrides }
}

describe("billing", () => {
	it("shows a business without a subscription as not limited", async () => {
		api.billing.mockResolvedValue(overview())
		renderPage(<BillingTab businessId={7} currency="AED" />)
		expect(await screen.findByText("No subscription")).toBeInTheDocument()
		expect(screen.getByText(/no payment provider/)).toBeInTheDocument()
		expect(screen.getByRole("button", { name: "Set up subscription" })).toBeInTheDocument()
	})
	it("sets up a subscription from its own price, currency and cycle, with a reason", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies, features: { billing: true } })
		api.billing.mockResolvedValue(overview())
		api.saveSubscription.mockResolvedValue(overview())
		renderPage(<BillingTab businessId={7} currency="AED" />)
		await userEvent.click(await screen.findByRole("button", { name: "Set up subscription" }))
		expect(screen.getByRole("dialog", { name: "Set up subscription" })).toBeInTheDocument()
		expect(screen.queryByText(/plan/i)).not.toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Save" }))
		expect(await screen.findByText("Enter a price, for example 199 or 199.50")).toBeInTheDocument()
		expect(api.saveSubscription).not.toHaveBeenCalled()
		await userEvent.type(screen.getByLabelText(/^Price/), "199.50")
		await userEvent.type(screen.getByLabelText(/Reason/), "Signed up by phone")
		await userEvent.click(screen.getByRole("button", { name: "Save" }))
		await waitFor(() =>
			expect(api.saveSubscription).toHaveBeenCalledWith(7, { price: "199.50", currency: "AED", cycle: "monthly", grace_days: 7, status: "active", reason: "Signed up by phone" }),
		)
	})
	it("shows every subscription state", async () => {
		for (const [status, text] of [
			["past_due", /Payment is overdue/],
			["suspended", /Nobody in this business can sign in/],
		] as const) {
			api.billing.mockResolvedValue(
				overview({
					subscription: { id: 1, business_id: 7, status, price: 199, currency: "AED", cycle: "monthly", starts_on: "2026-12-01", period_end: "2027-01-01", grace_days: 7, status_reason: "", notes: "" },
				}),
			)
			const { unmount } = renderPage(<BillingTab businessId={7} currency="AED" />)
			expect(await screen.findByText(text)).toBeInTheDocument()
			expect(screen.getByText("AED 199.00 / month")).toBeInTheDocument()
			expect(screen.getByRole("button", { name: "Change price" })).toBeInTheDocument()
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
	})

	it("has the same menu and cards while billing is on", async () => {
		signedIn(true)
		renderPage(<Shell />, { path: "/frame", route: "/frame" })
		expect(await screen.findByText("37")).toBeInTheDocument()
		expect(screen.getByText("Active users")).toBeInTheDocument()
		expect(screen.getAllByRole("button", { name: /Businesses|Audit Log/ }).length).toBeGreaterThan(0)
		expect(screen.queryByText(/plans|tiers/i)).not.toBeInTheDocument()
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
		subscribed: false,
		subscription_period_end: null,
		subscription_price: 0,
		subscription_currency: "",
		subscription_cycle: "",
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
		// POS's Seats column; every Transport user is Staff
		expect(screen.getByText("3 staff")).toBeInTheDocument()
		await userEvent.click(screen.getByRole("checkbox", { name: "Suspend Gulf Haulage LLC" }))
		expect(await screen.findByRole("dialog", { name: "Suspend business — Gulf Haulage LLC" })).toBeInTheDocument()
		await userEvent.type(screen.getByLabelText(/Reason/), "  Unpaid for two months  ")
		await userEvent.click(screen.getByRole("button", { name: "Suspend business" }))
		await waitFor(() => expect(api.lifecycle).toHaveBeenCalledWith(7, "suspend", "Unpaid for two months"))
	})

	it("shows what a business still owes next to its renewal, when billing is on", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies, features: { billing: true } })
		api.businesses.mockResolvedValue({ page: 1, limit: 20, total: 1, total_pages: 1, rows: [row({ balance_due: 150, balance_currency: "AED" } as Partial<Business>)] })
		renderPage(<BusinessesPage />, { path: "/list", route: "/list" })
		expect(await screen.findByText("AED 150.00 due")).toBeInTheDocument()
	})

	it("cannot switch an archived business from the list", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		api.businesses.mockResolvedValue({ page: 1, limit: 20, total: 1, total_pages: 1, rows: [row({ status: "archived" })] })
		renderPage(<BusinessesPage />, { path: "/list", route: "/list" })
		expect(await screen.findByRole("checkbox", { name: "Suspend Gulf Haulage LLC" })).toBeDisabled()
	})
})

describe("audit log (the POS console's audit table)", () => {
	const entry = {
		id: 1, admin_id: 1, admin_email: "ops@cloudhouse.test", business_id: 7, business_name: "Gulf Haulage", action: "business.suspend",
		reason: "Unpaid for two months", detail: { before: { status: "active" }, after: { status: "suspended" } }, ip: "10.0.0.1", user_agent: "", created_at: "2026-12-22T10:00:00Z",
	}
	it("lists who did what, to which business and why, in the kit's activity table", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		api.audit.mockResolvedValue({ page: 1, limit: 50, total: 1, total_pages: 1, rows: [entry] })
		renderPage(<ActivityPage />, { path: "/activity", route: "/activity" })
		expect(await screen.findByText("Unpaid for two months")).toBeInTheDocument()
		for (const heading of ["When", "Actor", "Action", "Business", "Detail", "Reason"]) expect(screen.getByRole("columnheader", { name: heading })).toBeInTheDocument()
		expect(screen.getByRole("cell", { name: "Gulf Haulage" })).toBeInTheDocument()
		expect(screen.getByText("status: active → suspended")).toBeInTheDocument()
	})
	it("filters by the actions actually recorded, as the server lists them", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		api.audit.mockResolvedValue({ page: 1, limit: 50, total: 1, total_pages: 1, rows: [entry] })
		api.auditActions.mockResolvedValue(["business.demo_extend", "business.suspend"])
		renderPage(<ActivityPage />, { path: "/activity", route: "/activity" })
		await screen.findByText("Unpaid for two months")
		await userEvent.click(screen.getByRole("button", { name: "Action" }))
		await userEvent.click(await screen.findByRole("option", { name: "Demo extended" }))
		await waitFor(() => expect(api.audit).toHaveBeenLastCalledWith(expect.objectContaining({ action: "business.demo_extend", page: 1 })))
	})
	it("searches on the server and says when nothing matches", async () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
		api.audit.mockResolvedValue({ page: 1, limit: 50, total: 0, total_pages: 0, rows: [] })
		renderPage(<ActivityPage />, { path: "/activity", route: "/activity" })
		expect(await screen.findByText("No actions logged yet.")).toBeInTheDocument()
		await userEvent.type(screen.getByLabelText("Search audit log"), "gulf")
		await waitFor(() => expect(api.audit).toHaveBeenLastCalledWith(expect.objectContaining({ search: "gulf", page: 1 })))
		expect(await screen.findByText("No actions match.")).toBeInTheDocument()
	})
	it("summarises only the fields that changed", () => {
		expect(detailSummary({ before: { name: "A", phone: "1" }, after: { name: "B", phone: "1" } })).toBe("name: A → B")
		expect(detailSummary(null)).toBe("")
	})
})

describe("production and demo businesses (the POS console's tabs)", () => {
	const business = (patch: Partial<Business> = {}) => ({
		id: 7, name: "Gulf Haulage LLC", code: "gulf-haulage", status: "active", status_reason: "", status_changed_at: null, contact_name: "",
		contact_email: "", contact_phone: "", address: "", country: "AE", currency: "AED", timezone: "Asia/Dubai", logo_updated_at: null,
		deletion_requested_at: null, purge_after: null, access_mode: "production", demo_expires_at: null, created_at: "2026-12-01T00:00:00Z",
		updated_at: "2026-12-01T00:00:00Z", user_count: 3, invoice_count: 12, last_login_at: null, subscribed: false, subscription_period_end: null, subscription_price: 0, subscription_currency: "", subscription_cycle: "", ...patch,
	})
	const listOf = (rows: unknown[], counts = { production: 4, demo: 2 }) => ({ page: 1, limit: 20, total: rows.length, total_pages: 1, rows, counts })
	const signedIn = () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies })
	}

	it("counts both tabs and lists a demo with its end date and actions", async () => {
		signedIn()
		const ends = new Date(Date.now() + 4.5 * 86400_000).toISOString()
		api.businesses.mockImplementation(({ mode }: { mode: string }) =>
			Promise.resolve(mode === "demo" ? listOf([business({ id: 8, name: "Trial Movers", access_mode: "demo", demo_expires_at: ends })]) : listOf([business()])),
		)
		renderPage(<BusinessesPage />, { path: "/list", route: "/list" })
		expect(await screen.findByRole("button", { name: "Production (4)" })).toBeInTheDocument()
		expect(screen.getByRole("button", { name: "+ New business" })).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Demo (2)" }))
		expect(await screen.findByText("Trial Movers")).toBeInTheDocument()
		expect(api.businesses).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "demo", page: 1 }))
		expect(screen.getByText("5 days left")).toBeInTheDocument()
		expect(screen.getByRole("button", { name: "+ New demo" })).toBeInTheDocument()
		expect(screen.getByRole("columnheader", { name: "Demo ends" })).toBeInTheDocument()
	})

	it("extends a demo with days and a reason", async () => {
		signedIn()
		api.businesses.mockResolvedValue(listOf([business({ access_mode: "demo", demo_expires_at: new Date(Date.now() - 86400_000).toISOString() })]))
		api.extendDemo.mockResolvedValue({})
		renderPage(<BusinessesPage />, { path: "/list", route: "/list" })
		await userEvent.click(await screen.findByRole("button", { name: "Demo (2)" }))
		expect(await screen.findByText("Expired 1 day ago")).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Extend" }))
		const dialog = screen.getByRole("heading", { name: "Extend demo — Gulf Haulage LLC" }).closest("form") as HTMLElement
		const [days, reason] = within(dialog).getAllByRole("textbox")
		await userEvent.clear(days!)
		await userEvent.type(days!, "14")
		await userEvent.type(reason!, "Customer asked for two more weeks")
		await userEvent.click(within(dialog).getByRole("button", { name: "Extend" }))
		await waitFor(() => expect(api.extendDemo).toHaveBeenCalledWith(7, 14, "Customer asked for two more weeks"))
	})

	it("has POS's toolbar, in POS's order", async () => {
		signedIn()
		api.businesses.mockResolvedValue(listOf([business()]))
		renderPage(<BusinessesPage />, { path: "/list", route: "/list" })
		await screen.findByRole("button", { name: "Rebuild all" })
		const toolbar = screen.getByRole("button", { name: "DevTools PIN" }).closest(".sa-toolbar") as HTMLElement
		// the toolbar's own buttons (the Status filter, a Transport extra, is a picker before them)
		const names = Array.from(toolbar.querySelectorAll(":scope > button.sa-btn")).map((b) => b.textContent?.trim())
		expect(names).toEqual(["DevTools PIN", "Demo period", "Rebuild all", "+ New business"])
	})

	it("sets the DevTools PIN the Transport app asks for", async () => {
		signedIn()
		api.businesses.mockResolvedValue(listOf([business()]))
		api.devtoolsPin.mockResolvedValue({ pin: "", updated_at: null })
		api.saveDevtoolsPin.mockResolvedValue({ pin: "482913", updated_at: "2026-12-23T10:00:00Z" })
		renderPage(<BusinessesPage />, { path: "/list", route: "/list" })
		await userEvent.click(await screen.findByRole("button", { name: "DevTools PIN" }))
		await screen.findByText(/No PIN set yet/)
		await userEvent.click(screen.getByRole("button", { name: "Set PIN" }))
		const input = document.querySelector<HTMLInputElement>(".sa-modal input[type=password]")!
		await userEvent.type(input, "12345")
		await userEvent.click(screen.getByRole("button", { name: "Save" }))
		expect(await screen.findByText("PIN must be 6 digits.")).toBeInTheDocument()
		expect(api.saveDevtoolsPin).not.toHaveBeenCalled()
		await userEvent.type(input, "6")
		await userEvent.click(screen.getByRole("button", { name: "Save" }))
		await waitFor(() => expect(api.saveDevtoolsPin).toHaveBeenCalledWith("123456"))
	})

	it("rebuilds every business one after another and shows each result", async () => {
		signedIn()
		api.businesses.mockResolvedValue(listOf([business()]))
		api.rebuildTargets.mockResolvedValue([
			{ id: 1, name: "Gulf Haulage LLC", code: "gulf" },
			{ id: 2, name: "Desert Movers", code: "desert" },
		])
		api.rebuildBusiness
			.mockResolvedValueOnce({ business_id: 1, invoices: 12, payments: 9, fixed: 2, finished_at: "2026-12-23T10:00:00Z" })
			.mockRejectedValueOnce(new Error("boom"))
		renderPage(<BusinessesPage />, { path: "/list", route: "/list" })
		await userEvent.click(await screen.findByRole("button", { name: "Rebuild all" }))
		expect(screen.getByRole("heading", { name: "Rebuild — all businesses" })).toBeInTheDocument()
		const dialog = screen.getByRole("heading", { name: "Rebuild — all businesses" }).closest("form") as HTMLElement
		await userEvent.type(within(dialog).getByRole("textbox"), "Figures drifted")
		await userEvent.click(screen.getByRole("button", { name: "Start rebuild" }))
		expect(await screen.findByText("1 of 2 rebuilt, 1 failed")).toBeInTheDocument()
		expect(screen.getByText("12 invoices and 9 payments checked; 2 invoices mended.")).toBeInTheDocument()
		expect(api.rebuildBusiness).toHaveBeenNthCalledWith(1, 1, "Figures drifted")
		expect(api.rebuildBusiness).toHaveBeenNthCalledWith(2, 2, "Figures drifted")
		expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument()
	})

	it("runs the rebuild under React's StrictMode (dev mounts twice) instead of staying queued", async () => {
		signedIn()
		api.businesses.mockResolvedValue(listOf([business()]))
		api.rebuildTargets.mockResolvedValue([{ id: 1, name: "Gulf Haulage LLC", code: "gulf" }])
		api.rebuildBusiness.mockResolvedValueOnce({ business_id: 1, invoices: 3, payments: 2, fixed: 0, finished_at: "2026-12-23T10:00:00Z" })
		renderPage(
			<StrictMode>
				<BusinessesPage />
			</StrictMode>,
			{ path: "/list", route: "/list" },
		)
		await userEvent.click(await screen.findByRole("button", { name: "Rebuild all" }))
		await userEvent.click(screen.getByRole("button", { name: "Start rebuild" }))
		expect(await screen.findByText(/^All 1 business(es)? rebuilt$/)).toBeInTheDocument()
		expect(api.rebuildBusiness).toHaveBeenCalledWith(1, "")
	})

	it("sets the default demo period from the toolbar", async () => {
		signedIn()
		api.businesses.mockResolvedValue(listOf([business()]))
		api.demoSettings.mockResolvedValue({ default_days: 7, updated_at: null })
		api.saveDemoSettings.mockResolvedValue({ default_days: 10, updated_at: null })
		renderPage(<BusinessesPage />, { path: "/list", route: "/list" })
		await userEvent.click(await screen.findByRole("button", { name: "Demo period" }))
		const dialog = screen.getByRole("heading", { name: "Demo period" }).closest("form") as HTMLElement
		const [days, reason] = within(dialog).getAllByRole("textbox")
		await waitFor(() => expect(days).toHaveValue("7"))
		await userEvent.clear(days!)
		await userEvent.type(days!, "10")
		await userEvent.type(reason!, "Longer trials this quarter")
		await userEvent.click(within(dialog).getByRole("button", { name: "Save" }))
		await waitFor(() => expect(api.saveDemoSettings).toHaveBeenCalledWith(10, "Longer trials this quarter"))
	})

	it("creates a demo with its period from the wizard", async () => {
		signedIn()
		api.moduleCatalog.mockResolvedValue([{ key: "dashboard", name: "Dashboard", description: "", depends_on: [], core: true, enabled: true }])
		api.createBusiness.mockResolvedValue({ business: { id: 8, name: "Trial Movers" }, staff: { id: 9, name: "Owner", email: "owner@example.com" }, password: "Xy7abcDEFgh2" })
		renderPage(<BusinessWizard detail={null} demo={{ days: 7, code: "demo-k7q2x9" }} onClose={() => {}} onOpenBusiness={() => {}} />)
		expect(screen.getByRole("heading", { name: "New demo" })).toBeInTheDocument()
		expect(screen.getByLabelText(/^Code/)).toHaveValue("demo-k7q2x9")
		await userEvent.type(screen.getByLabelText(/Business name/), "Trial Movers")
		for (let i = 0; i < 3; i++) await userEvent.click(screen.getByRole("button", { name: "Next" }))
		await userEvent.type(screen.getByLabelText(/^Name/), "Owner")
		await userEvent.type(screen.getByLabelText(/^Email/), "owner@example.com")
		await userEvent.click(screen.getByRole("button", { name: "Next" }))
		expect(screen.getByText(/7 days, then its users are blocked/)).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Create demo" }))
		await waitFor(() => expect(api.createBusiness).toHaveBeenCalledWith(expect.objectContaining({ code: "demo-k7q2x9", demo_days: 7 })))
	})
})

describe("the POS layouts of the wizard and the overview", () => {
	const billingOn = () => {
		writeSession("t", 3600)
		api.session.mockResolvedValue({ admin, currencies, features: { billing: true } })
	}
	it("creates a business without choosing what it pays, even with billing on", async () => {
		billingOn()
		api.moduleCatalog.mockResolvedValue([{ key: "dashboard", name: "Dashboard", description: "", depends_on: [], core: true, enabled: true }])
		api.createBusiness.mockResolvedValue({ business: { id: 8, name: "Desert Movers" }, staff: { id: 9, name: "Owner", email: "owner@example.com" }, password: "Xy7abcDEFgh2" })
		renderPage(<BusinessWizard detail={null} onClose={() => {}} onOpenBusiness={() => {}} />)
		expect(screen.getAllByText("Sections").length).toBeGreaterThan(0)
		// POS's fourth step is "Administrator"; a Transport business has only Staff
		expect(screen.getAllByText("First staff").length).toBeGreaterThan(0)
		expect(screen.queryByText("Administrator")).not.toBeInTheDocument()
		await userEvent.type(screen.getByLabelText(/Business name/), "Desert Movers")
		expect(screen.queryByText(/plan/i)).not.toBeInTheDocument()
		for (let i = 0; i < 3; i++) await userEvent.click(screen.getByRole("button", { name: "Next" }))
		await userEvent.type(screen.getByLabelText(/^Name/), "Owner")
		await userEvent.type(screen.getByLabelText(/^Email/), "owner@example.com")
		await userEvent.click(screen.getByRole("button", { name: "Next" }))
		await userEvent.click(screen.getByRole("button", { name: /Create business/ }))
		await waitFor(() => expect(api.createBusiness).toHaveBeenCalled())
		expect(api.createBusiness.mock.calls[0][0]).not.toHaveProperty("plan_id")
	})
	it("shows POS's three stats, Subscription and Business details with the first staff login", async () => {
		billingOn()
		api.billing.mockResolvedValue({ subscription: { id: 1, status: "active", price: 199, currency: "AED", cycle: "monthly", period_end: "2099-01-31" }, history: [], charges: [], payments: [] })
		api.users.mockResolvedValue([
			{ id: 10, name: "Staff", email: "staff@gulf.test", phone: "", role: "mechanic", is_active: true, last_login_at: null, created_at: "" },
			{ id: 9, name: "Owner", email: "owner@gulf.test", phone: "", role: "mechanic", is_active: true, last_login_at: null, created_at: "" },
		])
		const detail = {
			business: { id: 7, name: "Gulf Haulage LLC", code: "gulf", status: "active", status_reason: "", contact_name: "", contact_email: "", contact_phone: "", address: "", country: "AE", currency: "AED", timezone: "Asia/Dubai", logo_updated_at: null, access_mode: "production", demo_expires_at: null, created_at: "2026-12-01T00:00:00Z" },
			stats: { users: 4, active_users: 3, customers: 9, invoices: 30, expenses: 2, last_login_at: null, last_invoice_at: null },
			settings: { invoice_number_preview: "INV-2026-0001", company_name: "Gulf Haulage LLC", tax_label: "VAT", tax_id_label: "TRN", company_trn: "", default_payment_terms: "", bank_name: "", bank_account_no: "", bank_iban: "" },
			modules: [],
		} as unknown as BusinessDetail
		renderPage(<OverviewTab detail={detail} onChange={() => {}} />)
		expect(await screen.findByText("Seats in use")).toBeInTheDocument()
		expect(screen.getByText("Staff logins")).toBeInTheDocument()
		expect(screen.getAllByText("Renews / expires").length).toBe(2)
		expect(screen.queryByText("Customers")).not.toBeInTheDocument()
		expect(screen.getByRole("heading", { name: "Subscription" })).toBeInTheDocument()
		expect(await screen.findByText("AED 199.00 / month")).toBeInTheDocument()
		expect(screen.getByText(/^3 staff in use$/)).toBeInTheDocument()
		expect(screen.queryByText(/plan/i)).not.toBeInTheDocument()
		expect(screen.getByText("First staff login")).toBeInTheDocument()
		// the earliest account, whatever order the list comes in
		expect(await screen.findByText("owner@gulf.test")).toBeInTheDocument()
		expect(screen.queryByText(/admin/i)).not.toBeInTheDocument()
	})
})

describe("features (the POS console's switches, saved at once)", () => {
	const mod = (key: string, name: string, patch: Record<string, unknown> = {}) => ({ key, name, description: "", depends_on: [] as string[], core: false, enabled: false, ...patch })
	it("turns a module on with what it needs, and puts it back when saving fails", async () => {
		const modules = [mod("dashboard", "Dashboard", { core: true, enabled: true }), mod("customers", "Customers"), mod("invoices", "Invoices", { depends_on: ["customers"] })]
		const { AxiosError, AxiosHeaders } = await import("axios")
		const refused = new AxiosError("x", "400", undefined, undefined, { status: 400, statusText: "", headers: {}, config: { headers: new AxiosHeaders() }, data: { error: "Couldn't save the modules, please try again" } })
		api.updateModules.mockResolvedValueOnce(modules.map((m) => ({ ...m, enabled: true }))).mockRejectedValueOnce(refused)
		renderPage(<FeaturesDialog business={{ id: 7, name: "Gulf Haulage" } as Business} modules={modules} onClose={() => {}} />)
		expect(screen.getByRole("heading", { name: "Features — Gulf Haulage" })).toBeInTheDocument()
		await userEvent.click(screen.getByRole("checkbox", { name: "Invoices" }))
		await waitFor(() => expect(api.updateModules).toHaveBeenCalledWith(7, ["dashboard", "customers", "invoices"]))
		expect(await screen.findByText("Invoices on: saved")).toBeInTheDocument()
		await userEvent.click(screen.getByRole("checkbox", { name: "Customers" }))
		await waitFor(() => expect(api.updateModules).toHaveBeenLastCalledWith(7, ["dashboard"]))
		expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't save the modules")
		expect(screen.getByRole("checkbox", { name: "Customers" })).toBeChecked()
	})
})

describe("the business's Staff tab", () => {
	const person = (id: number, name: string, is_active = true) => ({ id, name, email: `${name.toLowerCase().replace(/ /g, ".")}@gulf.test`, phone: "", role: "mechanic" as const, is_active, last_login_at: null, created_at: "" })
	it("lists everyone as Staff, has no role switch, and adds staff without a role choice", async () => {
		api.users.mockResolvedValue([person(9, "Owner"), person(10, "Driver One", false)])
		api.createUser.mockResolvedValue({ user: person(11, "New Driver"), password: "Xy7abcDEFgh2" })
		renderPage(<UsersTab businessId={7} />)
		expect(await screen.findByRole("heading", { name: "Staff" })).toBeInTheDocument()
		expect(await screen.findAllByRole("cell", { name: "Staff" })).toHaveLength(2)
		expect(screen.queryByText(/admin/i)).not.toBeInTheDocument()
		expect(screen.queryByRole("button", { name: /Make/ })).not.toBeInTheDocument()
		expect(screen.getByRole("button", { name: "Deactivate" })).toBeInTheDocument()
		expect(screen.getByRole("button", { name: "Activate" })).toBeInTheDocument()
		expect(screen.getAllByRole("button", { name: "Reset password" })).toHaveLength(2)

		await userEvent.click(screen.getByRole("button", { name: "+ Add staff" }))
		const dialog = await screen.findByRole("dialog", { name: "Add staff" })
		expect(within(dialog).queryByText("Role")).not.toBeInTheDocument()
		expect(within(dialog).getByText(/added as Staff/)).toBeInTheDocument()
		await userEvent.type(within(dialog).getByLabelText(/^Name/), "New Driver")
		await userEvent.type(within(dialog).getByLabelText(/^Email/), "new.driver@gulf.test")
		await userEvent.click(within(dialog).getByRole("button", { name: "Add staff" }))
		await waitFor(() => expect(api.createUser).toHaveBeenCalledWith(7, { name: "New Driver", email: "new.driver@gulf.test", phone: "" }))
		expect(await screen.findByTestId("one-time-password")).toHaveTextContent("Xy7abcDEFgh2")
	})
})
