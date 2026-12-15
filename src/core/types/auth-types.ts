export interface AuthUser {
	id: number
	name: string
	email: string
	role: string
	/** What this account may do (from the server). Sessions saved before permissions existed do not have it. */
	permissions?: string[]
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
