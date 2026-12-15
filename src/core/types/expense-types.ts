import type { Currency, ListParams, PaymentMode } from "@/core/types/api-types"

export interface Expense {
	id: number
	expense_date: string
	category_id: number
	category_name: string
	description: string
	amount: number
	currency: Currency
	mode: PaymentMode
	bank_name: string
	reference: string
	notes: string
	created_by: number
	created_by_name: string
	created_by_active: boolean
	updated_by: number | null
	updated_by_name: string
	created_at: string
	updated_at: string
	attachment_count: number
	/** only when one expense is loaded (getById, create, update), not in lists */
	attachments?: ExpenseAttachment[]
}

/** A receipt or bill attached to an expense. The file is downloaded separately. */
export interface ExpenseAttachment {
	id: number
	expense_id: number
	file_name: string
	content_type: string
	size_bytes: number
	uploaded_by: number
	created_at: string
}

export interface ExpensePayload {
	expense_date: string
	category_id: number
	description: string
	amount: number
	mode: PaymentMode
	bank_name: string
	reference: string
	notes: string
	/** attachments to take off when updating */
	remove_attachment_ids?: number[]
}

export interface ExpenseFilters {
	search?: string
	category_id?: number
	mode?: string
	from_date?: string
	to_date?: string
}

export interface ExpenseListParams extends ListParams, ExpenseFilters {}

export interface ExpenseCategory {
	id: number
	name: string
	is_active: boolean
	expense_count: number
	created_at: string
	updated_at: string
}

/** One slice of a breakdown (a category or a payment mode). */
export interface AmountRow {
	key: string
	label: string
	amount: number
	count: number
}

export interface ExpenseSummary {
	total: number
	count: number
	today: number
	this_week: number
	this_month: number
	by_category: AmountRow[]
	by_mode: AmountRow[]
}

export interface ExpenseSummaryResult {
	summary: ExpenseSummary
	group: "day" | "week" | "month"
	series: { period: string; amount: number }[]
}
