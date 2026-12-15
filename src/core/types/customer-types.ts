import type { Currency } from "@/core/types/api-types"
import type { VehiclePayload } from "@/core/types/vehicle-types"

export interface CurrencyAmount {
	currency: Currency
	amount: number
}

export interface Customer {
	id: number
	name: string
	company: string
	phone: string
	email: string
	address: string
	country: string
	tax_id: string
	default_currency: Currency
	notes: string
	is_active: boolean
	created_at: string
	outstanding?: CurrencyAmount[]
}

export type CustomerPayload = Omit<Customer, "id" | "created_at" | "outstanding"> & {
	/** Only sent when adding a customer; saved together with it. Vehicles of an existing customer are managed on its own page. */
	vehicles?: VehiclePayload[]
}

export interface CustomerListParams {
	page?: number
	limit?: number
	search?: string
	is_active?: string
}
