import { http } from "./client"
import type {
	AuditRow,
	Business,
	BusinessDetail,
	AccessMode,
	BusinessPage,
	DemoSettings,
	BusinessSettings,
	Currency,
	Member,
	ModuleState,
	Page,
	PlatformAdmin,
	PlatformDashboard,
	ProvisionInput,
	ProvisionResult,
	LoginAsInput,
	LoginAsResult,
	SupportSession,
	BusinessExport,
	BusinessDeletion,
	DeletionInput,
	Features,
	Plan,
	PlanInput,
	BillingOverview,
	SubscriptionStatus,
	BillingPayment,
	DevtoolsPin,
	RebuildResult,
	RebuildTarget,
} from "./types"

interface Envelope<T> {
	success: boolean
	data: T
	message?: string
}

async function get<T>(url: string, params?: Record<string, string | number | undefined>): Promise<T> {
	const res = await http.get<Envelope<T>>(url, { params })
	return res.data.data
}

async function send<T>(method: "post" | "patch" | "put" | "delete", url: string, body?: unknown): Promise<T> {
	const res = await http.request<Envelope<T>>({ method, url, data: body })
	return res.data.data
}

export const platformApi = {
	login: (email: string, password: string) =>
		send<{ token: string; admin: PlatformAdmin; expires_in: number }>("post", "/login", { email, password }),
	session: () => get<{ admin: PlatformAdmin; currencies: Currency[]; features?: Features }>("/session"),
	changePassword: (current_password: string, new_password: string, confirm_password: string) =>
		send<{ token: string }>("patch", "/password", { current_password, new_password, confirm_password }),
	dashboard: () => get<PlatformDashboard>("/dashboard"),
	businesses: (params: { status?: string; mode?: AccessMode; search?: string; page?: number; limit?: number }) => get<BusinessPage>("/businesses", params),
	business: (id: number) => get<BusinessDetail>(`/businesses/${id}`),
	createBusiness: (input: ProvisionInput) => send<ProvisionResult>("post", "/businesses", input),
	updateBusiness: (id: number, input: Partial<Business>) => send<Business>("patch", `/businesses/${id}/update`, input),
	lifecycle: (id: number, action: "suspend" | "reactivate" | "archive" | "restore", reason: string) =>
		send<Business>("post", `/businesses/${id}/${action}`, { reason }),
	demoSettings: () => get<DemoSettings>("/demo-settings"),
	saveDemoSettings: (default_days: number, reason: string) => send<DemoSettings>("put", "/demo-settings", { default_days, reason }),
	devtoolsPin: () => get<DevtoolsPin>("/devtools-pin"),
	saveDevtoolsPin: (pin: string) => send<DevtoolsPin>("put", "/devtools-pin", { pin }),
	rebuildTargets: () => get<RebuildTarget[]>("/rebuild-targets"),
	rebuildBusiness: (id: number, reason: string) => send<RebuildResult>("post", `/businesses/${id}/rebuild`, { reason }),
	extendDemo: (id: number, days: number, reason: string) => send<Business>("post", `/businesses/${id}/demo`, { action: "extend", days, reason }),
	convertDemo: (id: number, input: { name: string; code: string; reason: string }) =>
		send<Business>("post", `/businesses/${id}/demo`, { action: "convert", ...input }),
	users: (id: number) => get<Member[]>(`/businesses/${id}/users`),
	createUser: (id: number, input: { name: string; email: string; phone: string }) =>
		send<{ user: Member; password: string }>("post", `/businesses/${id}/users`, input),
	setUserStatus: (id: number, uid: number, is_active: boolean, reason: string) =>
		send<Member>("patch", `/businesses/${id}/users/${uid}/status`, { is_active, reason }),
	resetPassword: (id: number, uid: number, reason: string) =>
		send<{ password: string }>("post", `/businesses/${id}/users/${uid}/reset-password`, { reason }),
	loginAs: (id: number, input: LoginAsInput) => send<LoginAsResult>("post", `/businesses/${id}/login-as`, input),
	supportSessions: (params: { business_id?: number; mine?: boolean; open?: boolean; page?: number; limit?: number }) =>
		get<Page<SupportSession>>("/impersonations", {
			business_id: params.business_id,
			mine: params.mine ? "true" : undefined,
			open: params.open ? "true" : undefined,
			page: params.page,
			limit: params.limit,
		}),
	endSupportSession: (id: number) => send<unknown>("post", `/impersonations/${id}/end`),
	exports: (id: number) => get<BusinessExport[]>(`/businesses/${id}/exports`),
	requestExport: (id: number, reason: string) => send<BusinessExport>("post", `/businesses/${id}/export`, { reason }),
	/** Downloads an archive through the API (with the console's sign-in), never through a public link. */
	downloadExport: async (exportId: number): Promise<{ blob: Blob; fileName: string }> => {
		try {
			const res = await http.get(`/exports/${exportId}/download`, { responseType: "blob", timeout: 300000 })
			const disposition = String(res.headers["content-disposition"] ?? "")
			const fileName = /filename="([^"]+)"/.exec(disposition)?.[1] ?? `export-${exportId}.zip`
			return { blob: res.data as Blob, fileName }
		} catch (error) {
			// errors arrive as a blob too: turn the server's message back into JSON
			const data = (error as { response?: { data?: unknown } }).response?.data
			if (data instanceof Blob) {
				try {
					;(error as { response: { data: unknown } }).response.data = JSON.parse(await data.text())
				} catch {
					// not JSON: keep the generic message
				}
			}
			throw error
		}
	},
	deletions: (id: number) => get<BusinessDeletion[]>(`/businesses/${id}/deletions`),
	requestDeletion: (id: number, input: DeletionInput) => send<BusinessDeletion>("post", `/businesses/${id}/deletion`, input),
	cancelDeletion: (id: number, reason: string) => send<BusinessDeletion>("post", `/businesses/${id}/deletion/cancel`, { reason }),
	confirmDeletion: (id: number, input: DeletionInput) => send<BusinessDeletion>("post", `/businesses/${id}/deletion/confirm`, input),
	plans: () => get<Plan[]>("/plans"),
	createPlan: (input: PlanInput) => send<Plan>("post", "/plans", input),
	updatePlan: (id: number, input: PlanInput) => send<Plan>("patch", `/plans/${id}`, input),
	deletePlan: (id: number, reason: string) => send<{ id: number }>("delete", `/plans/${id}`, { reason }),
	billing: (id: number) => get<BillingOverview>(`/businesses/${id}/billing`),
	assignPlan: (id: number, input: { plan_id: number; status?: "trial" | "active"; starts_on?: string; period_end?: string; notes?: string; reason: string }) =>
		send<BillingOverview>("put", `/businesses/${id}/subscription`, input),
	setSubscriptionStatus: (id: number, input: { status: SubscriptionStatus; reason: string; period_end?: string }) =>
		send<BillingOverview>("post", `/businesses/${id}/subscription/status`, input),
	createCharge: (id: number, input: { description: string; amount: string; due_on: string }) =>
		send<BillingOverview>("post", `/businesses/${id}/charges`, input),
	cancelCharge: (id: number, chargeId: number, reason: string) => send<BillingOverview>("post", `/businesses/${id}/charges/${chargeId}/cancel`, { reason }),
	recordPayment: (id: number, chargeId: number, input: { amount: string; paid_on: string; mode: BillingPayment["mode"]; reference: string }) =>
		send<BillingOverview>("post", `/businesses/${id}/charges/${chargeId}/payments`, input),
	audit: (params: { business_id?: number; action?: string; search?: string; page?: number; limit?: number }) =>
		get<Page<AuditRow>>("/audit-log", params),
	auditActions: () => get<string[]>("/audit-log/actions"),
	settings: (id: number) => get<BusinessSettings>(`/businesses/${id}/settings`),
	updateSettings: (id: number, input: Partial<BusinessSettings>) => send<BusinessSettings>("patch", `/businesses/${id}/settings`, input),
	updateLocale: (id: number, input: { currency: string; timezone: string }) => send<Business>("patch", `/businesses/${id}/locale`, input),
	moduleCatalog: () => get<ModuleState[]>("/modules"),
	modules: (id: number) => get<ModuleState[]>(`/businesses/${id}/modules`),
	updateModules: (id: number, enabled: string[]) => send<ModuleState[]>("put", `/businesses/${id}/modules`, { enabled }),
	uploadLogo: async (id: number, file: File) => {
		const form = new FormData()
		form.append("logo", file)
		const res = await http.put<Envelope<Business>>(`/businesses/${id}/logo`, form)
		return res.data.data
	},
	removeLogo: (id: number) => send<Business>("delete", `/businesses/${id}/logo`),
	logoUrl: (id: number) => `/businesses/${id}/logo`,
	logoBlob: async (id: number): Promise<Blob | null> => {
		const res = await http.get(`/businesses/${id}/logo`, { responseType: "blob", validateStatus: (s) => s === 200 || s === 404 })
		return res.status === 200 ? (res.data as Blob) : null
	},
}
