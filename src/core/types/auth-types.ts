/** The signed-in user's business, from the session: its name, locale and invoice wording. */
export interface SessionBusiness {
	id: number
	name: string
	code: string
	status: string
	currency: string
	currency_symbol?: string
	currency_name?: string
	currency_major_name?: string
	currency_minor_name?: string
	currency_decimals: number
	timezone: string
	tax_label: string
	tax_id_label: string
	logo_updated_at: string | null
}

export interface AuthUser {
	id: number
	name: string
	email: string
	role: string
	/**
	 * What this account may do (from the server): the role's permissions, less those of modules the business has turned
	 * off. Sessions saved before permissions existed do not have it, and then nothing is allowed until the session is
	 * read again.
	 */
	permissions?: string[]
	/** The modules turned on for the business (e.g. "invoices", "expenses"). */
	modules?: string[]
	business?: SessionBusiness
	/** Set when CloudHouse support is signed in as this member (login-as): the app shows a banner that cannot be hidden. */
	impersonation?: SupportInfo | null
	/** Only sent while the platform's optional billing pack is on. */
	subscription?: SubscriptionInfo | null
}

export interface SupportInfo {
	id: number
	admin_name: string
	admin_email: string
	mode: "read" | "write"
	expires_at: string
}

/** A support session as the business's staff see it under Settings → Support access. */
export interface SupportSessionRecord {
	id: number
	admin_name: string
	admin_email: string
	target_name: string
	target_email: string
	mode: "read" | "write"
	reason: string
	write_reason: string
	started_at: string | null
	expires_at: string | null
	ended_at: string | null
	ended_by: string
	state: "pending" | "active" | "ended"
}

export interface LoginPayload {
	email: string
	password: string
}

export interface LoginResult {
	token: string
	user: AuthUser
}

export interface PasswordPayload {
	current_password: string
	new_password: string
	confirm_password: string
}

/** The business's CloudHouse subscription (optional billing pack). Suspended or cancelled cannot sign in at all. */
export interface SubscriptionInfo {
	status: "trial" | "active" | "past_due" | "suspended" | "cancelled"
	plan_name: string
	period_end: string | null
	grace_ends: string | null
}
