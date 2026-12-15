import type { Invoice } from "@/core/types/invoice-types"

type BalanceFields = Pick<Invoice, "status" | "total" | "paid_amount">

// Cancelled and closed invoices carry no balance (a closed invoice has its shortfall written off)
export function invoiceBalance(invoice: BalanceFields): number {
	if (invoice.status === "cancelled" || invoice.status === "closed") return 0
	return Math.max(0, Math.round((invoice.total - invoice.paid_amount) * 100) / 100)
}

export function paidPercent(invoice: BalanceFields): number {
	if (!(invoice.total > 0)) return 0
	return Math.min(100, Math.round((invoice.paid_amount / invoice.total) * 100))
}
