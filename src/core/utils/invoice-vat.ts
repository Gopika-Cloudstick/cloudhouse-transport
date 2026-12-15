import type { InvoiceItem } from "@/core/types/invoice-types"

/** VAT percent pre-filled on a line when an invoice is created with VAT included (UAE standard rate). */
export const DEFAULT_VAT_PERCENT = 5

/** The only VAT rates a line may carry. */
export const ALLOWED_VAT_PERCENTS = [5, 0] as const

/** Maps any stored/typed value onto an allowed rate: 0 stays 0, anything above 0 becomes the standard rate. */
export function normalizeVatPercent(value: unknown): number {
	return Number(value) > 0 ? DEFAULT_VAT_PERCENT : 0
}

/** An invoice has VAT included when at least one of its lines carries a VAT percent above 0. */
export function invoiceHasVat(items: Pick<InvoiceItem, "tax_percent">[] | null | undefined): boolean {
	return (items ?? []).some((item) => Number(item.tax_percent) > 0)
}
