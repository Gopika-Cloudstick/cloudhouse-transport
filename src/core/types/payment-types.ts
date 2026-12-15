import type { Currency, PaymentMode } from "@/core/types/api-types"

export interface Payment {
	id: number
	invoice_id: number
	amount: number
	paid_on: string
	mode: PaymentMode
	bank_name: string
	reference: string
	notes: string
	created_at: string
}

export interface PaymentRow {
	id: number
	invoice_id: number
	invoice_number: string
	customer_name: string
	currency: Currency
	amount: number
	paid_on: string
	mode: PaymentMode
	bank_name: string
	reference: string
	notes: string
}

export interface PaymentPayload {
	amount: number
	paid_on: string
	mode: PaymentMode
	bank_name: string
	reference: string
	notes: string
}
