// Shapes of the platform API (backend/controllers/platform_*.go).

export type BusinessStatus = "active" | "suspended" | "archived"
/** The only business role, stored as "mechanic" and shown as "Staff". There is no business-level admin: the console's
 * own accounts (Super Admins) are a separate kind of account. */
export type Role = "mechanic"

export interface PlatformAdmin {
	id: number
	name: string
	email: string
	is_active: boolean
	last_login_at: string | null
	created_at: string
}

export interface Currency {
	code: string
	symbol: string
	name: string
	minor_name: string
	decimals: number
}

export interface Business {
	id: number
	name: string
	code: string
	status: BusinessStatus
	status_reason: string
	status_changed_at: string | null
	contact_name: string
	contact_email: string
	contact_phone: string
	address: string
	country: string
	currency: string
	timezone: string
	logo_updated_at: string | null
	/** The business's look, set in the wizard's Branding step; an empty colour is the default look. */
	brand: Brand
	deletion_requested_at: string | null
	purge_after: string | null
	/** Production, or a demo that ends at demo_expires_at (its users are blocked after it). */
	access_mode: AccessMode
	/** How the business works: with the mobile app, or on the website. "Login as" follows it. */
	app_type: AppType
	demo_expires_at: string | null
	created_at: string
	updated_at: string
}

export type AppType = "mobile" | "web"
export const APP_TYPE_LABEL: Record<AppType, string> = { mobile: "Mobile app", web: "Website" }
export type AccessMode = "production" | "demo"

export interface BusinessRow extends Business {
	user_count: number
	invoice_count: number
	last_login_at: string | null
	/** Whether the business has a subscription (billing pack), the end of its current period and its price, for the
	 * Subscription column (false / null / 0 / "" without one). */
	subscribed: boolean
	subscription_period_end: string | null
	subscription_price: number
	subscription_currency: string
	subscription_cycle: string
	/** Still owed on due charges (billing pack), in balance_currency; 0 when nothing is due. */
	balance_due: number
	balance_currency: string
}

/** A page of the businesses list, with both Production and Demo counted (same status and search). */
export interface BusinessPage extends Page<BusinessRow> {
	counts: Record<AccessMode, number>
}

export interface DevtoolsPin {
	/** "" until one is set. */
	pin: string
	updated_at: string | null
}

/** One business "Rebuild all" rebuilds (production and demo, any status). */
export interface RebuildTarget {
	id: number
	name: string
	code: string
}

/** What one business's rebuild found and mended. */
export interface RebuildResult {
	business_id: number
	invoices: number
	payments: number
	fixed: number
	finished_at: string
}

export interface DemoSettings {
	default_days: number
	updated_at: string | null
}

export interface BusinessStats {
	users: number
	active_users: number
	customers: number
	invoices: number
	expenses: number
	last_login_at: string | null
	last_invoice_at: string | null
}

export interface BusinessSettings {
	invoice_prefix: string
	invoice_include_year: boolean
	invoice_padding: number
	next_invoice_number: number
	invoice_number_preview: string
	company_name: string
	company_address: string
	company_phone: string
	company_email: string
	company_trn: string
	bank_name: string
	bank_account_name: string
	bank_account_no: string
	bank_iban: string
	bank_branch: string
	bank_swift: string
	tax_label: string
	tax_id_label: string
	invoice_footer_note: string
	default_payment_terms: string
}

export interface ModuleState {
	key: string
	name: string
	description: string
	depends_on: string[]
	core: boolean
	enabled: boolean
}

export interface BusinessDetail {
	business: Business
	settings: BusinessSettings
	stats: BusinessStats
	modules: ModuleState[]
}

export interface Member {
	id: number
	name: string
	email: string
	phone: string
	role: Role
	is_active: boolean
	created_at: string
	last_login_at: string | null
}

export interface AuditRow {
	id: number
	admin_id: number | null
	admin_email: string
	business_id: number | null
	business_name: string
	action: string
	reason: string
	detail: Record<string, unknown>
	ip: string
	user_agent: string
	created_at: string
}

export interface Page<T> {
	page: number
	limit: number
	total: number
	total_pages: number
	rows: T[]
}

export interface PlatformDashboard {
	businesses: { total: number; by_status: Record<BusinessStatus, number> }
	totals: {
		new_businesses_30d: number
		users: number
		active_users: number
		signed_in_30d: number
		invoices: number
		invoices_30d: number
		customers: number
		expenses: number
	}
	recent_businesses: BusinessRow[]
	suspended_businesses: BusinessRow[]
	recent_activity: AuditRow[]
}

/** A business's look (backend models.Brand): the app's accent and top bar, and the invoice letterhead. `resolved`
 * holds the colours the kit's resolveBrandColors gives, so the app and the invoices draw what the preview shows. */
export interface Brand {
	color: string
	secondary_color: string
	nav_text_color: string
	on_brand_text_color: string
	logo_display: string
	logo_avatar: boolean
	font_family: string
	font_scale: string
	header_layout: string
	short_name: string
	tagline: string
	resolved: { brand: string; nav: string; nav2: string; nav_fg: string; on_brand: string; nav_ink: string }
}

export interface ProvisionInput {
	/** Optional: the default look without it. */
	brand?: Brand
	name: string
	code: string
	contact_name: string
	contact_email: string
	contact_phone: string
	address: string
	country: string
	app_type: AppType
	currency: string
	timezone: string
	tax_label: string
	tax_id_label: string
	invoice_prefix: string
	modules: string[]
	/** The business's first staff member, who gets a one-time password. */
	staff: { name: string; email: string; phone: string }
	/** Set: the business is created as a demo of this many days (1 to 365). */
	demo_days?: number
}

export interface ProvisionResult {
	business: Business
	staff: { id: number; name: string; email: string }
	password: string
}

// Login-as (backend/controllers/platform_impersonation.go). The one-time code is returned once and never stored.
export type SupportMode = "read" | "write"
export type SupportState = "pending" | "active" | "ended"

export interface SupportSession {
	id: number
	admin_id: number
	admin_email: string
	admin_name: string
	business_id: number | null
	business_name: string
	target_user_id: number | null
	target_name: string
	target_email: string
	/** As it was when the session was opened: older rows may hold "admin", the business role before migration 0035. */
	target_role: string
	mode: SupportMode
	reason: string
	write_reason: string
	code_expires_at: string
	code_used_at: string | null
	started_at: string | null
	expires_at: string | null
	ended_at: string | null
	ended_by: string
	ip: string
	started_ip: string
	created_at: string
	state: SupportState
}

export interface LoginAsInput {
	target_user_id?: number
	mode: SupportMode
	reason: string
	write_reason?: string
	password?: string
}

export interface LoginAsResult {
	session: SupportSession
	code: string
	code_expires_at: string
}

export type ExportStatus = "pending" | "running" | "completed" | "failed" | "expired"

/** One archive of a business's data. Where the file is stored is never sent to the console. */
export interface BusinessExport {
	id: number
	business_id: number | null
	business_name: string
	business_code: string
	status: ExportStatus
	reason: string
	requested_by_email: string
	size_bytes: number
	sha256: string
	error: string
	attempts: number
	created_at: string
	completed_at: string | null
	expires_at: string | null
	downloaded_at: string | null
	download_count: number
}

export type DeletionStatus = "scheduled" | "cancelled" | "confirmed" | "running" | "completed" | "failed"

/** A permanent deletion: who asked, who confirmed, when it runs and what it removed. */
export interface BusinessDeletion {
	id: number
	business_id: number | null
	deleted_business_id: number
	business_name: string
	business_code: string
	status: DeletionStatus
	reason: string
	export_id: number | null
	requested_by_email: string
	requested_at: string
	purge_after: string
	cancelled_by_email: string
	cancelled_at: string | null
	cancel_reason: string
	confirmed_by_email: string
	confirmed_at: string | null
	attempts: number
	last_error: string
	completed_at: string | null
	counts: Record<string, number> | null
}

export interface DeletionInput {
	reason?: string
	password: string
	confirm_code: string
}

export interface Features {
	billing: boolean
}

export type BillingCycle = "monthly" | "yearly"
export type SubscriptionStatus = "trial" | "active" | "past_due" | "suspended" | "cancelled"

export interface Subscription {
	id: number
	business_id: number
	status: SubscriptionStatus
	price: number
	currency: string
	cycle: BillingCycle
	starts_on: string
	period_end: string | null
	grace_days: number
	status_reason: string
	notes: string
}

export interface SubscriptionEvent {
	id: number
	event: "assigned" | "changed" | "status_changed" | "automatic"
	from_status: string
	to_status: string
	reason: string
	admin_email: string
	created_at: string
}

export interface Charge {
	id: number
	description: string
	amount: number
	paid_amount: number
	currency: string
	due_on: string
	status: "due" | "paid" | "cancelled"
	created_by_email: string
	created_at: string
}

export interface BillingPayment {
	id: number
	charge_id: number
	amount: number
	paid_on: string
	mode: "bank_transfer" | "cash" | "cheque" | "other"
	reference: string
	recorded_by_email: string
}

export interface BillingOverview {
	subscription: Subscription | null
	history: SubscriptionEvent[]
	charges: Charge[]
	payments: BillingPayment[]
}

/** Starts a business's subscription, or changes what it pays (status and start stay). Amounts are strings with up to
 * 2 decimals; the currency defaults to the business's own, the grace period to 7 days. */
export interface SubscriptionInput {
	price: string
	currency: string
	cycle: BillingCycle
	grace_days: number
	/** A new subscription only: starts as a trial or active (default active). */
	status?: "trial" | "active"
	starts_on?: string
	period_end?: string
	notes?: string
	reason: string
}
