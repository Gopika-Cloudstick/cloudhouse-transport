export interface Staff {
	id: number
	name: string
	email: string
	role: string
	phone: string
	address: string
	city: string
	postal_code: string
	state: string
	country: string
	is_active: boolean
	created_at: string
}

/** No password: the server generates one when the staff member is added. */
export interface StaffPayload {
	name: string
	email: string
	phone: string
	address: string
	city: string
	postal_code: string
	state: string
	country: string
	is_active: boolean
}

/** A generated password is returned only in this response; it is never shown again. */
export interface StaffCreateResult {
	staff: Staff
	password: string
	message: string
}
