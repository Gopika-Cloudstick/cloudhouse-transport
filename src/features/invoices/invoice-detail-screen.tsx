import { router } from "expo-router"
import { useState } from "react"
import { Pressable, View } from "react-native"

import { PERMISSIONS } from "@/core/permissions"
import { deleteInvoiceMessage, INVOICE_ON_DUE, dueLabel, dueNote, invoiceActions, statusLabel } from "@/core/rules/invoice-rules"
import { invoiceService } from "@/core/services/invoiceService"
import type { Invoice } from "@/core/types/invoice-types"
import { confirmAction } from "@/core/utils/confirm"
import { getErrorMessage } from "@/core/utils/error"
import { customerPersonName, formatAmount, formatDate, formatMoney } from "@/core/utils/format"
import { invoiceBalance, paidPercent } from "@/core/utils/invoice-balance"
import { amountInWords, formatNumber, lineVat, round2 } from "@/core/utils/invoice-calc"
import { invoiceHasVat } from "@/core/utils/invoice-vat"
import { showToast } from "@/core/utils/toast"
import { PaymentHistorySheet } from "@/features/payments/payment-history-sheet"
import { PaymentSheet } from "@/features/payments/payment-sheet"
import { useInvoice, useRefreshOnFocus } from "@/hooks/queries"
import { refreshAfter } from "@/hooks/query-client"
import { leave } from "@/hooks/use-form-save"
import { usePermission, useUserId } from "@/hooks/use-session"
import { colors, fonts } from "@/theme/theme"
import { Button, IconButton, IconTile, Row } from "@/ui/controls"
import { HeroAmount, HeroCard, HeroFigures, HeroPill } from "@/ui/hero"
import { BackHeader, BottomBar, Card, DetailRow, Notice, Progress, QueryGate, Screen, ScrollPage, SectionHeader, StaleNotice } from "@/ui/layout"
import { ActionSheet } from "@/ui/sheet"
import { Txt } from "@/ui/text"
import { EndInvoiceSheet } from "./end-invoice-sheet"
import { statusTone } from "./invoice-row"
import { ShareInvoiceSheet } from "./share-invoice-sheet"

type OpenSheet = "" | "menu" | "pay" | "payments" | "cancel" | "close" | "share"

export function InvoiceDetailScreen({ invoiceId }: { invoiceId: number }) {
	const userId = useUserId()
	const query = useInvoice(invoiceId)
	useRefreshOnFocus(query)
	const rights = { edit: usePermission(PERMISSIONS.invoiceEdit), manage: usePermission(PERMISSIONS.invoiceManage), remove: usePermission(PERMISSIONS.invoiceDelete), pay: usePermission(PERMISSIONS.paymentCreate) }
	const [sheet, setSheet] = useState<OpenSheet>("")
	const [busy, setBusy] = useState(false)
	const invoice = query.data
	const can = invoice ? invoiceActions(invoice, rights) : null
	const close = () => setSheet("")

	const run = async (work: () => Promise<void>, done: () => void) => {
		setBusy(true)
		try {
			await work()
			done()
		} catch (problem) {
			showToast(getErrorMessage(problem), "error")
		} finally {
			setBusy(false)
			void refreshAfter("invoices")
		}
	}

	const remove = async (target: Invoice) => {
		if (!(await confirmAction({ title: "Delete invoice", message: deleteInvoiceMessage(target), confirmLabel: "Delete", danger: true }))) return
		await run(
			() => invoiceService.remove(userId, target.id),
			() => {
				showToast(`Invoice ${target.invoice_number} deleted`)
				leave()
			},
		)
	}

	const reopen = async (target: Invoice) => {
		if (!(await confirmAction({ title: "Reopen invoice", message: `Reopen invoice ${target.invoice_number}?`, confirmLabel: "Reopen" }))) return
		await run(
			() => invoiceService.reopen(userId, target.id),
			() => showToast(`Invoice ${target.invoice_number} reopened`),
		)
	}

	const hasMenu = can && (can.edit || can.viewPayments || can.close || can.cancel || can.reopen || can.remove)
	return (
		<Screen header={<BackHeader title={invoice?.invoice_number ?? "Invoice"} right={hasMenu ? <IconButton icon="more" label="More actions" disabled={busy} onPress={() => setSheet("menu")} /> : undefined} />}>
			<ScrollPage refresh={query.refetch}>
				<StaleNotice query={query} />
				<QueryGate query={query} notFound="This invoice no longer exists.">
					{() => (invoice ? <InvoiceContent invoice={invoice} onPayments={() => setSheet("payments")} /> : null)}
				</QueryGate>
			</ScrollPage>
			{invoice && can ? (
				<BottomBar>
					{can.share ? <IconButton kind="tall" icon="share" label="Share invoice" onPress={() => setSheet("share")} /> : null}
					<Button kind="outline" icon="document" label="Document" onPress={() => router.push(`/invoices/${invoice.id}/document`)} style={can.pay ? { paddingHorizontal: 14 } : { flex: 1 }} />
					{can.pay ? <Button label="Record payment" disabled={busy} onPress={() => setSheet("pay")} style={{ flex: 1, paddingHorizontal: 8 }} /> : null}
				</BottomBar>
			) : null}
			{invoice && can && sheet === "menu" ? (
				<ActionSheet
					title={invoice.invoice_number}
					onClose={close}
					actions={[
						can.edit && { label: "Edit invoice", icon: "edit", onPress: () => router.push(`/invoices/${invoice.id}/edit`) },
						can.viewPayments && { label: "View payment details", icon: "receipt", onPress: () => setSheet("payments") },
						can.close && { label: "Close invoice", icon: "lock", note: "Write off what is left of the balance", onPress: () => setSheet("close") },
						can.cancel && { label: "Cancel invoice", icon: "ban", onPress: () => setSheet("cancel") },
						can.reopen && { label: "Reopen", icon: "refresh", onPress: () => void reopen(invoice) },
						can.remove && { label: "Delete", icon: "trash", danger: true, onPress: () => void remove(invoice) },
					]}
				/>
			) : null}
			{invoice && sheet === "pay" ? <PaymentSheet invoice={invoice} onClose={close} /> : null}
			{invoice && sheet === "payments" ? <PaymentHistorySheet invoice={invoice} onClose={close} /> : null}
			{invoice && (sheet === "cancel" || sheet === "close") ? <EndInvoiceSheet invoice={invoice} kind={sheet} onClose={close} /> : null}
			{invoice && sheet === "share" ? <ShareInvoiceSheet invoice={invoice} onClose={close} /> : null}
		</Screen>
	)
}

function InvoiceContent({ invoice, onPayments }: { invoice: Invoice; onPayments: () => void }) {
	const cancelled = invoice.status === "cancelled"
	const closed = invoice.status === "closed"
	const note = dueNote(invoice)
	const items = invoice.items ?? []
	const deductions = invoice.deductions ?? []
	const payments = invoice.payments ?? []
	const hasVat = invoiceHasVat(items)
	const company = invoice.customer.company || invoice.customer.name
	const person = customerPersonName(invoice.customer)
	const vehicle = invoice.vehicle
	const total = formatAmount(invoice.total).split(".")
	const period = invoice.period_from && invoice.period_to ? `${formatDate(invoice.period_from)} to ${formatDate(invoice.period_to)}` : ""
	return (
		<>
			<HeroCard>
				<Row>
					<HeroPill label={statusLabel(invoice.status, invoice.is_overdue)} tone={statusTone(invoice.status, invoice.is_overdue)} />
					<Txt v="caption" color={note.bad ? colors.onInkBad : colors.onInkMuted}>
						{cancelled || closed || invoice.status === "paid" ? note.text : dueLabel(invoice)}
					</Txt>
				</Row>
				<Txt v="muted" color={colors.onInkMuted} style={{ marginTop: 18 }}>
					Invoice total
				</Txt>
				<HeroAmount whole={total[0]} decimals={total[1]} label={formatMoney(invoice.total)} />
				<View style={{ marginTop: 16 }}>
					<Progress percent={paidPercent(invoice)} dark />
				</View>
				<HeroFigures
					items={[
						{ label: `Paid · ${paidPercent(invoice)}%`, value: formatMoney(invoice.paid_amount) },
						...(cancelled ? [] : [{ label: closed ? "Written off" : "Balance", value: formatMoney(closed ? invoice.written_off : invoiceBalance(invoice)) }]),
					]}
				/>
			</HeroCard>

			{cancelled ? <Notice tone="neutral" icon="ban" text={`Cancelled${invoice.cancelled_at ? " on " + formatDate(invoice.cancelled_at) : ""}${invoice.cancel_reason ? ". Reason: " + invoice.cancel_reason : ""}`} /> : null}
			{closed ? <Notice tone="neutral" icon="lock" text={`Closed${invoice.closed_at ? " on " + formatDate(invoice.closed_at) : ""}${invoice.close_note ? ". Note: " + invoice.close_note : ""}`} /> : null}

			<Card style={{ flexDirection: "row", gap: 16 }}>
				<Pressable accessibilityRole="link" accessibilityLabel={`Customer ${company}`} onPress={() => router.push(`/customers/${invoice.customer_id}`)} style={{ flex: 1 }}>
					<Txt v="caption">Customer</Txt>
					<Txt v="strong" style={{ marginTop: 2, textDecorationLine: "underline" }}>
						{company}
					</Txt>
					{person ? <Txt v="caption">{person}</Txt> : null}
				</Pressable>
				<View style={{ flex: 1, paddingLeft: 16, borderLeftWidth: 1, borderLeftColor: colors.line }}>
					<Txt v="caption">Vehicle</Txt>
					<Txt v="strong" style={{ marginTop: 2 }}>
						{vehicle?.vehicle_number ?? "—"}
					</Txt>
					{vehicle && (vehicle.vehicle_type || vehicle.model) ? <Txt v="caption">{[vehicle.vehicle_type, vehicle.model].filter(Boolean).join(" · ")}</Txt> : null}
				</View>
			</Card>

			<Card style={{ paddingVertical: 8 }}>
				<DetailRow label="Invoice date" value={formatDate(invoice.issue_date)} />
				<DetailRow label="Due date" value={!invoice.due_date ? INVOICE_ON_DUE : `${formatDate(invoice.due_date)}${cancelled || closed || invoice.status === "paid" ? "" : ` (${note.text})`}`} color={note.bad ? colors.danger : undefined} />
				{period ? <DetailRow label="Invoice period" value={period} /> : null}
				{invoice.ref_number ? <DetailRow label="Ref number" value={invoice.ref_number} /> : null}
				{invoice.attention ? <DetailRow label="Attn" value={invoice.attention} /> : null}
				{invoice.project_name ? <DetailRow label="Project name" value={invoice.project_name} /> : null}
			</Card>

			<SectionHeader title="Items" />
			<Card padded={false}>
				{items.map((item, index) => {
					const gross = round2(item.amount + lineVat(item.amount, item.tax_percent))
					const details = [
						`${formatNumber(item.quantity)} × ${formatAmount(item.unit_price)}`,
						item.discount_percent > 0 ? `${formatNumber(item.discount_percent)}% discount` : "",
						item.tax_percent > 0 ? `VAT ${formatNumber(item.tax_percent)}%` : hasVat ? "VAT not included" : "VAT 0%",
					]
					return (
						<View key={item.id} accessible style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 12, borderTopWidth: index > 0 ? 1 : 0, borderTopColor: colors.line }}>
							<View style={{ flex: 1 }}>
								<Txt v="strong" style={{ lineHeight: 20 }}>
									{item.description}
								</Txt>
								<Txt v="caption" style={{ marginTop: 2 }}>
									{details.filter(Boolean).join(" · ")}
								</Txt>
							</View>
							<Txt v="amountS">{formatMoney(gross)}</Txt>
						</View>
					)
				})}
			</Card>

			<Card style={{ paddingVertical: 10 }}>
				<DetailRow label="Taxable amount" value={formatMoney(invoice.subtotal)} />
				<DetailRow label="VAT" value={formatMoney(invoice.tax_total)} />
				{deductions.length > 0 ? <DetailRow label="Total before deductions" value={formatMoney(round2(invoice.subtotal + invoice.tax_total))} /> : null}
				{deductions.map((item) => (
					<DetailRow key={item.id} label={`Deduction · ${item.description}`} value={`− ${formatMoney(item.amount)}`} />
				))}
				<Row style={{ marginTop: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.line }}>
					<Txt v="strong" style={{ fontSize: 15, fontFamily: fonts.bold }}>
						{deductions.length > 0 ? "Net payable" : "Total"}
					</Txt>
					<Txt v="amount">{formatMoney(invoice.total)}</Txt>
				</Row>
				<Txt v="caption" style={{ marginTop: 6 }}>
					{amountInWords(invoice.total)}
				</Txt>
			</Card>

			{payments.length > 0 ? (
				<>
					<SectionHeader title={`Payments (${payments.length})`} action="Details" onAction={onPayments} />
					<Card padded={false}>
						{payments.map((payment, index) => (
							<View key={payment.id} accessible style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderTopWidth: index > 0 ? 1 : 0, borderTopColor: colors.line }}>
								<IconTile icon="check" tone="success" round />
								<View style={{ flex: 1 }}>
									<Txt v="strong">{formatDate(payment.paid_on)}</Txt>
									<Txt v="caption" style={{ marginTop: 2 }}>
										{[payment.mode, payment.bank_name, payment.reference].filter(Boolean).join(" · ")}
									</Txt>
								</View>
								<Txt v="amountS" color={colors.success}>
									{formatMoney(payment.amount)}
								</Txt>
							</View>
						))}
					</Card>
				</>
			) : null}

			{invoice.payment_terms || invoice.notes ? (
				<Card style={{ gap: 10 }}>
					{invoice.payment_terms ? (
						<View>
							<Txt v="caption">Payment terms</Txt>
							<Txt selectable>{invoice.payment_terms}</Txt>
						</View>
					) : null}
					{invoice.notes ? (
						<View>
							<Txt v="caption">Notes</Txt>
							<Txt selectable>{invoice.notes}</Txt>
						</View>
					) : null}
				</Card>
			) : null}
		</>
	)
}
