import { router } from "expo-router"
import { View } from "react-native"

import { dueNote, statusLabel } from "@/core/rules/invoice-rules"
import type { Invoice, InvoiceStatus } from "@/core/types/invoice-types"
import { formatDate, formatMoney } from "@/core/utils/format"
import { invoiceBalance } from "@/core/utils/invoice-balance"
import { colors } from "@/theme/theme"
import type { Tone } from "@/theme/theme"
import { Avatar, Pill } from "@/ui/controls"
import { ListRow } from "@/ui/layout"
import { Txt } from "@/ui/text"

export function statusTone(status: InvoiceStatus, isOverdue: boolean): Tone {
	if (isOverdue) return "danger"
	if (status === "partial") return "warning"
	if (status === "cancelled" || status === "closed") return "muted"
	return status === "paid" ? "success" : "neutral"
}

export function InvoiceStatusPill({ invoice, large, dot }: { invoice: Pick<Invoice, "status" | "is_overdue">; large?: boolean; dot?: boolean }) {
	return <Pill large={large} dot={dot} label={statusLabel(invoice.status, invoice.is_overdue)} tone={statusTone(invoice.status, invoice.is_overdue)} />
}

interface Props {
	invoice: Invoice
	first: boolean
	/** On a customer's own page the invoice number is the title, because the customer is already known. */
	byNumber?: boolean
}

/** One invoice as a row inside a card; opens the invoice. */
export function InvoiceRow({ invoice, first, byNumber = false }: Props) {
	const customer = invoice.customer?.company || invoice.customer?.name || ""
	const note = dueNote(invoice)
	const balance = invoiceBalance(invoice)
	const open = balance > 0
	return (
		<ListRow first={first} onPress={() => router.push(`/invoices/${invoice.id}`)} label={`Invoice ${invoice.invoice_number}, ${customer}, ${formatMoney(invoice.total)}, ${statusLabel(invoice.status, invoice.is_overdue)}`}>
			{byNumber ? null : <Avatar name={customer} />}
			<View style={{ flex: 1 }}>
				<Txt v="strong" numberOfLines={1}>
					{byNumber ? invoice.invoice_number : customer}
				</Txt>
				<Txt v="caption" numberOfLines={1} style={{ marginTop: 2 }}>
					{byNumber ? [formatDate(invoice.issue_date), invoice.vehicle?.vehicle_number].filter(Boolean).join(" · ") : invoice.invoice_number}
				</Txt>
				{byNumber && open ? (
					<Txt v="caption" numberOfLines={1} color={note.bad ? colors.danger : colors.textMuted}>
						{`Due ${formatDate(invoice.due_date)} · Balance ${formatMoney(balance)}`}
					</Txt>
				) : null}
			</View>
			<View style={{ alignItems: "flex-end", gap: 4 }}>
				<Txt v="amountS">{formatMoney(invoice.total)}</Txt>
				<InvoiceStatusPill invoice={invoice} dot />
			</View>
		</ListRow>
	)
}
