import type { Currency, PaymentMode } from "@/core/types/api-types"
import type { AmountRow, Expense } from "@/core/types/expense-types"
import type { Invoice } from "@/core/types/invoice-types"
import type { PaymentRow } from "@/core/types/payment-types"
import type { PeriodRange } from "@/core/utils/period"

export interface DashboardTotals {
	total_billed: number
	received: number
	outstanding: number
	overdue: number
	invoice_count: number
	invoices_this_month: number
}

export interface MonthlyRow {
	month: string
	billed: number
	received: number
}

export interface ModeRow {
	mode: PaymentMode
	amount: number
	count: number
}

/** Financial overview. Net is cash basis: received (payments, by payment date) − expenses (by expense date), in the period. */
export interface DashboardExpenses {
	period_from: string | null
	period_to: string | null
	total: number
	count: number
	today: number
	this_month: number
	received_in_period: number
	net: number
	by_category: AmountRow[]
	by_mode: AmountRow[]
	monthly: { month: string; received: number; expenses: number }[]
	recent: Expense[]
}

export interface Dashboard {
	currency: Currency
	totals: DashboardTotals
	monthly: MonthlyRow[]
	modes: ModeRow[]
	customer_count: number
	active_customer_count: number
	recent_invoices: Invoice[]
	recent_payments: PaymentRow[]
	/** null for users who may not see the company's finances (staff). */
	expenses: DashboardExpenses | null
}

export type DashboardPeriod = PeriodRange
