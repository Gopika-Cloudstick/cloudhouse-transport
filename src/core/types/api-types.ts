// Mirrors Currencies and PaymentModes in backend/controllers/helper.go
export const CURRENCIES = ["AED"] as const
export const PAYMENT_MODES = ["Cash", "UPI", "Card", "Bank Transfer"] as const

/** Payment modes that can carry a bank. Keep in step with BankModes in backend/controllers/helper.go. */
export const BANK_PAYMENT_MODES: readonly PaymentMode[] = ["UPI", "Card", "Bank Transfer"]

export type Currency = (typeof CURRENCIES)[number]
export type PaymentMode = (typeof PAYMENT_MODES)[number]

export interface Paginated<T> {
	page: number
	limit: number
	total: number
	total_pages: number
	data: T[]
}

export interface ListParams {
	page?: number
	limit?: number
	search?: string
}
