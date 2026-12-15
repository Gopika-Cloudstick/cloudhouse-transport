import { router } from "expo-router"
import { StyleSheet, View } from "react-native"

import type { Dashboard } from "@/core/types/dashboard-types"
import type { PaymentRow } from "@/core/types/payment-types"
import { formatAmount, formatDate, formatMoney, plural } from "@/core/utils/format"
import { InvoiceRow } from "@/features/invoices/invoice-row"
import { colors, fonts, radius } from "@/theme/theme"
import type { Tone } from "@/theme/theme"
import { DonutCard, PairedBars } from "@/ui/charts"
import { IconTile } from "@/ui/controls"
import type { IconName } from "@/ui/icon"
import { Card, ListRow, Progress, SectionHeader } from "@/ui/layout"
import { Txt } from "@/ui/text"
import { modeColor } from "./palette"

/** The dashboard's all-time part: money received and due, the last months, and the latest records. */
export function DashboardSummary({ data }: { data: Dashboard }) {
	const { totals } = data
	const percent = totals.total_billed > 0 ? Math.round((totals.received / totals.total_billed) * 100) : 0
	const invoices = data.recent_invoices ?? []
	const payments = data.recent_payments ?? []
	return (
		<>
			<ReceivedHero received={totals.received} billed={totals.total_billed} percent={percent} invoiceCount={totals.invoice_count} />
			<View style={styles.tiles}>
				<StatTile icon="clock" tone="warning" label="Outstanding" value={formatMoney(totals.outstanding)} note={`${totals.total_billed > 0 ? 100 - percent : 0}% still to collect`} />
				<StatTile icon="alert" tone="danger" label="Overdue" value={formatMoney(totals.overdue)} note={totals.overdue > 0 ? "Needs follow-up" : "All on time"} />
			</View>
			<PairedBars
				title="Billed vs received"
				series={[
					{ label: "Billed", color: colors.chartBilled },
					{ label: "Received", color: colors.accent },
				]}
				months={(data.monthly ?? []).map((row) => ({ month: row.month, values: [row.billed, row.received] }))}
			/>
			<SectionHeader title="Recent invoices" action="View all" onAction={() => router.navigate("/invoices")} />
			<Card padded={false}>
				{invoices.length === 0 ? <EmptyRow text="No invoices yet" /> : invoices.map((invoice, index) => <InvoiceRow key={invoice.id} invoice={invoice} first={index === 0} />)}
			</Card>
			<DonutCard
				title="Payment modes"
				subtitle="By amount received"
				centerLabel="received"
				emptyMessage="No payments yet"
				rows={(data.modes ?? []).map((row) => ({ key: row.mode, label: row.mode, amount: row.amount, color: modeColor(row.mode) }))}
			/>
			<SectionHeader title="Recent payments" />
			<Card padded={false}>{payments.length === 0 ? <EmptyRow text="No payments yet" /> : payments.map((payment, index) => <PaymentLine key={payment.id} payment={payment} first={index === 0} />)}</Card>
		</>
	)
}

function ReceivedHero({ received, billed, percent, invoiceCount }: { received: number; billed: number; percent: number; invoiceCount: number }) {
	const [whole, decimals] = formatAmount(received).split(".")
	return (
		<View style={styles.hero}>
			<View style={styles.ring} />
			<Txt v="muted" color={colors.onInkMuted}>
				Total received
			</Txt>
			<Txt v="hero" color="#FFFFFF" numberOfLines={1} adjustsFontSizeToFit accessibilityLabel={formatMoney(received)} style={{ marginTop: 6 }}>
				<Txt color={colors.onInkMuted} style={styles.currency}>
					AED{" "}
				</Txt>
				{whole}
				<Txt color={colors.onInkMuted} style={styles.decimals}>
					.{decimals}
				</Txt>
			</Txt>
			<View style={{ marginTop: 14 }}>
				<Progress percent={percent} dark />
			</View>
			<View style={styles.heroFoot}>
				<Txt v="caption" color={colors.onInkMuted} style={{ flexShrink: 1 }}>
					{`${percent}% of ${formatMoney(billed)} billed`}
				</Txt>
				<Txt v="caption" color={colors.onInkMuted}>
					{plural(invoiceCount, "invoice")}
				</Txt>
			</View>
		</View>
	)
}

interface StatTileProps {
	icon: IconName
	tone: Tone
	label: string
	value: string
	note: string
	/** Shows the amount in red, for a negative balance. */
	bad?: boolean
}

export function StatTile({ icon, tone, label, value, note, bad = false }: StatTileProps) {
	return (
		<View accessible accessibilityLabel={`${label}, ${value}. ${note}`} style={styles.tile}>
			<IconTile icon={icon} tone={tone} size={32} />
			<Txt v="caption" style={{ marginTop: 10 }}>
				{label}
			</Txt>
			<Txt v="amountL" numberOfLines={1} adjustsFontSizeToFit color={bad ? colors.danger : colors.ink} style={{ marginTop: 2 }}>
				{value}
			</Txt>
			<Txt v="caption" style={{ marginTop: 2 }}>
				{note}
			</Txt>
		</View>
	)
}

export function EmptyRow({ text }: { text: string }) {
	return (
		<Txt v="muted" align="center" style={{ paddingVertical: 24 }}>
			{text}
		</Txt>
	)
}

function PaymentLine({ payment, first }: { payment: PaymentRow; first: boolean }) {
	const mode = payment.mode + (payment.bank_name ? ` (${payment.bank_name})` : "")
	return (
		<ListRow first={first} onPress={() => router.push(`/invoices/${payment.invoice_id}`)} label={`${payment.customer_name}, ${formatMoney(payment.amount)} received, ${mode}, ${formatDate(payment.paid_on)}, invoice ${payment.invoice_number}`}>
			<View style={[styles.modeDot, { backgroundColor: modeColor(payment.mode) }]} />
			<View style={{ flex: 1 }}>
				<Txt v="strong" numberOfLines={1}>
					{payment.customer_name}
				</Txt>
				<Txt v="caption" numberOfLines={2} style={{ marginTop: 2 }}>
					{`${payment.invoice_number} · ${mode} · ${formatDate(payment.paid_on)}`}
				</Txt>
			</View>
			<Txt v="amountS" color={colors.success}>
				{`+ ${formatMoney(payment.amount)}`}
			</Txt>
		</ListRow>
	)
}

const styles = StyleSheet.create({
	hero: { overflow: "hidden", backgroundColor: colors.ink, borderRadius: radius.hero, padding: 20 },
	ring: { position: "absolute", top: -60, right: -50, width: 230, height: 230, borderRadius: 115, borderWidth: 30, borderColor: "rgba(42,79,224,0.3)" },
	currency: { fontFamily: fonts.displayMedium, fontSize: 16, letterSpacing: 0 },
	decimals: { fontFamily: fonts.display, fontSize: 20 },
	heroFoot: { flexDirection: "row", justifyContent: "space-between", gap: 12, marginTop: 10 },
	tiles: { flexDirection: "row", gap: 12 },
	tile: { flex: 1, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, padding: 16 },
	modeDot: { width: 10, height: 10, borderRadius: 5 },
})
