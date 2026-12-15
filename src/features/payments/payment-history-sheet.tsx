import { View } from "react-native"

import { runningBalances } from "@/core/rules/payment-rules"
import type { Invoice } from "@/core/types/invoice-types"
import { formatAmount, formatDate, formatMoney } from "@/core/utils/format"
import { invoiceBalance } from "@/core/utils/invoice-balance"
import { colors } from "@/theme/theme"
import { Row } from "@/ui/controls"
import { Sheet } from "@/ui/sheet"
import { Txt } from "@/ui/text"
import { SummaryBox } from "./summary-box"

/** Every payment received on an invoice and the balance left after each one. Read-only, as on the web. */
export function PaymentHistorySheet({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
	const rows = runningBalances(invoice.total, invoice.payments ?? [])
	return (
		<Sheet title="Payment details" onClose={onClose}>
			<Txt v="muted" style={{ marginTop: -10 }}>
				{invoice.invoice_number}
			</Txt>
			<SummaryBox
				items={[
					{ label: "Invoice total", value: formatAmount(invoice.total) },
					{ label: "Total paid", value: formatAmount(invoice.paid_amount) },
					{ label: "Balance due", value: formatAmount(invoiceBalance(invoice)), strong: true },
				]}
			/>
			{rows.length === 0 ? (
				<Txt v="muted" align="center" style={{ paddingVertical: 20 }}>
					No payments recorded yet.
				</Txt>
			) : (
				<View>
					{rows.map(({ payment, after }, index) => (
						<View key={payment.id} style={{ paddingVertical: 12, gap: 3, borderTopWidth: index > 0 ? 1 : 0, borderTopColor: colors.line }}>
							<Row>
								<Txt v="strong">{formatDate(payment.paid_on)}</Txt>
								<Txt v="amount">{formatMoney(payment.amount)}</Txt>
							</Row>
							<Row>
								<Txt v="caption" style={{ flex: 1 }}>
									{[payment.mode, payment.bank_name].filter(Boolean).join(" · ")}
								</Txt>
								<Txt v="caption">{`Balance after: ${formatMoney(after)}`}</Txt>
							</Row>
							{payment.reference ? <Txt v="caption" selectable>{`Ref: ${payment.reference}`}</Txt> : null}
							{payment.notes ? <Txt v="caption" selectable>{`Notes: ${payment.notes}`}</Txt> : null}
						</View>
					))}
				</View>
			)}
			{invoice.written_off > 0 ? <Txt v="muted">{`Written off: ${formatMoney(invoice.written_off)}`}</Txt> : null}
		</Sheet>
	)
}
