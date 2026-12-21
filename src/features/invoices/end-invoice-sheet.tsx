import { useState } from "react"

import { invoiceService } from "@/core/services/invoiceService"
import type { Invoice } from "@/core/types/invoice-types"
import { formatAmount } from "@/core/utils/format"
import { invoiceBalance } from "@/core/utils/invoice-balance"
import { showToast } from "@/core/utils/toast"
import { SummaryBox } from "@/features/payments/summary-box"
import { refreshAfter } from "@/hooks/query-client"
import { useSave } from "@/hooks/use-form-save"
import { useUserId } from "@/hooks/use-session"
import { Button, Row } from "@/ui/controls"
import { TextField } from "@/ui/fields"
import { Notice } from "@/ui/layout"
import { Sheet } from "@/ui/sheet"
import { Txt } from "@/ui/text"

const TEXTS = {
	cancel: {
		title: "Cancel",
		explanation:
			"The invoice stays on record but stops counting in your totals, balances and overdue amounts. Any payments already recorded stay on the invoice but are left out of the dashboard totals. You can reopen it later.",
		field: "Reason",
		placeholder: "e.g. Customer cancelled the order",
		keep: "Keep invoice",
		action: "Cancel invoice",
		working: "Cancelling…",
		done: "cancelled",
	},
	close: {
		title: "Close",
		explanation:
			"Use this when the customer has settled and will not pay the rest. The invoice is closed, the remaining balance stops counting as outstanding or overdue, and no more payments can be added. You can reopen it later.",
		field: "Note",
		placeholder: "e.g. Settled with a discount, final payment received",
		keep: "Keep open",
		action: "Close invoice",
		working: "Closing…",
		done: "closed",
	},
} as const

/** Cancelling an invoice, or closing it and writing off what is left. */
export function EndInvoiceSheet({ invoice, kind, onClose }: { invoice: Invoice; kind: "cancel" | "close"; onClose: () => void }) {
	const userId = useUserId()
	const text = TEXTS[kind]
	const [note, setNote] = useState("")
	const { saving, error, save } = useSave()

	const submit = async () => {
		const done = await save(() => invoiceService[kind](userId, invoice.id, note.trim()))
		void refreshAfter("invoices")
		if (!done) return
		showToast(`Invoice ${invoice.invoice_number} ${text.done}`)
		onClose()
	}

	return (
		<Sheet
			title={`${text.title} ${invoice.invoice_number}`}
			onClose={onClose}
			locked={saving}
			footer={
				<Row>
					<Button kind="outline" label={text.keep} disabled={saving} onPress={onClose} style={{ flex: 1, paddingHorizontal: 8 }} />
					<Button kind={kind === "cancel" ? "danger" : "primary"} label={saving ? text.working : text.action} busy={saving} onPress={() => void submit()} style={{ flex: 1, paddingHorizontal: 8 }} />
				</Row>
			}
		>
			{kind === "close" ? (
				<SummaryBox
					items={[
						{ label: "Invoice total", value: formatAmount(invoice.total) },
						{ label: "Received", value: formatAmount(invoice.paid_amount) },
						{ label: "Written off", value: formatAmount(invoiceBalance(invoice)), strong: true },
					]}
				/>
			) : null}
			<Txt v="muted">{text.explanation}</Txt>
			<TextField label={text.field} optional multiline maxLength={200} value={note} onChangeText={setNote} placeholder={text.placeholder} editable={!saving} />
			{error ? <Notice tone="danger" text={error} /> : null}
		</Sheet>
	)
}
