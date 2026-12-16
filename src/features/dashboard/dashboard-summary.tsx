import { router } from "expo-router"
import { Pressable, StyleSheet, View } from "react-native"

import type { Dashboard, DashboardExpenses } from "@/core/types/dashboard-types"
import type { PaymentRow } from "@/core/types/payment-types"
import { formatAmount, formatDate, formatMoney, plural } from "@/core/utils/format"
import type { PeriodKey } from "@/core/utils/period"
import { InvoiceRow } from "@/features/invoices/invoice-row"
import { colors, fonts } from "@/theme/theme"
import { DonutCard, PairedBars, Sparkline } from "@/ui/charts"
import { Icon } from "@/ui/icon"
import { HeroAmount, HeroCard } from "@/ui/hero"
import { Card, ListRow, Progress, SectionHeader } from "@/ui/layout"
import { Txt } from "@/ui/text"
import { EmptyRow, StatTile } from "./dashboard-parts"
import type { PeriodChoice } from "./dashboard-parts"
import { modeColor } from "./palette"

const QUICK_PERIODS: { value: PeriodKey; label: string }[] = [
	{ value: "today", label: "Today" },
	{ value: "this_month", label: "This month" },
	{ value: "six_months", label: "6 months" },
]

/** The dashboard's top part: the hero, the invoice figures, the last months and the latest records. */
export function DashboardSummary({ data, choice }: { data: Dashboard; choice: PeriodChoice }) {
	const { totals } = data
	const percent = totals.total_billed > 0 ? Math.round((totals.received / totals.total_billed) * 100) : 0
	const invoices = data.recent_invoices ?? []
	const payments = data.recent_payments ?? []
	return (
		<>
			{data.expenses ? <NetHero expenses={data.expenses} choice={choice} /> : <ReceivedHero received={totals.received} billed={totals.total_billed} percent={percent} invoiceCount={totals.invoice_count} />}
			<SectionHeader title="Invoices" right={<Txt v="caption">{`${plural(totals.invoice_count, "invoice")} in total`}</Txt>} />
			<View style={styles.tiles}>
				<StatTile label="Total billed" value={formatMoney(totals.total_billed)} note={plural(totals.invoice_count, "invoice")} />
				<StatTile label="Received" value={formatMoney(totals.received)} note={`${percent}% of billed`} />
				<StatTile label="Outstanding" value={formatMoney(totals.outstanding)} note={`${totals.total_billed > 0 ? 100 - percent : 0}% still to collect`} />
				<StatTile label="Overdue" value={formatMoney(totals.overdue)} note={totals.overdue > 0 ? "Needs follow-up" : "All on time"} bad={totals.overdue > 0} />
			</View>
			<PairedBars
				title="Billed vs received"
				series={[
					{ label: "Billed", color: colors.chartBilled },
					{ label: "Received", color: colors.ink },
				]}
				months={(data.monthly ?? []).map((row) => ({ month: row.month, values: [row.billed, row.received] }))}
			/>
			<SectionHeader title="Recent invoices" action="View all" onAction={() => router.navigate("/invoices")} />
			{invoices.length === 0 ? (
				<Card padded={false}>
					<EmptyRow text="No invoices yet" />
				</Card>
			) : (
				<View style={styles.list}>
					{invoices.map((invoice) => (
						<Card key={invoice.id} padded={false}>
							<InvoiceRow invoice={invoice} first />
						</Card>
					))}
				</View>
			)}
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

/** Money received minus money spent in the chosen period, with the monthly trend. For users who may see the company's finances. */
function NetHero({ expenses, choice }: { expenses: DashboardExpenses; choice: PeriodChoice }) {
	const [whole, decimals] = formatAmount(expenses.net).split(".")
	const trend = (expenses.monthly ?? []).map((row) => row.received - row.expenses)
	const behind = expenses.net < 0
	return (
		<HeroCard>
			<View accessibilityRole="radiogroup" accessibilityLabel="Period" style={styles.switch}>
				{QUICK_PERIODS.map((option) => {
					const active = option.value === choice.period
					return (
						<Pressable key={option.value} accessibilityRole="radio" accessibilityState={{ checked: active }} hitSlop={{ top: 6, bottom: 6 }} onPress={() => choice.setPeriod(option.value)} style={[styles.switchItem, active && styles.switchActive]}>
							<Txt v="label" color={active ? "#FFFFFF" : colors.onInkMuted}>
								{option.label}
							</Txt>
						</Pressable>
					)
				})}
			</View>
			<Txt v="muted" color={colors.onInkMuted} style={{ marginTop: 20 }}>{`Net balance · ${choice.label}`}</Txt>
			<HeroAmount whole={whole} decimals={decimals} label={`Net balance ${formatMoney(expenses.net)}, ${choice.label}`} />
			<View style={styles.note}>
				<Icon name="trendUp" size={14} strokeWidth={2.4} color={behind ? colors.onInkBad : colors.onInkGood} />
				<Txt v="label" color={behind ? colors.onInkBad : colors.onInkGood}>
					{behind ? "Spent more than received" : "Received minus expenses"}
				</Txt>
			</View>
			{trend.length > 1 ? (
				<View style={{ marginTop: 10 }}>
					<Sparkline values={trend} label="Net balance for each of the last months" />
				</View>
			) : null}
			<View style={styles.foot}>
				<View style={{ flex: 1 }}>
					<Txt v="caption" color={colors.onInkMuted}>
						Received
					</Txt>
					<Txt v="amount" color="#FFFFFF" numberOfLines={1} adjustsFontSizeToFit style={styles.footValue}>
						{formatMoney(expenses.received_in_period)}
					</Txt>
				</View>
				<View style={[styles.footSide, { flex: 1 }]}>
					<Txt v="caption" color={colors.onInkMuted}>
						Expenses
					</Txt>
					<Txt v="amount" color="#FFFFFF" numberOfLines={1} adjustsFontSizeToFit style={styles.footValue}>
						{formatMoney(expenses.total)}
					</Txt>
				</View>
			</View>
		</HeroCard>
	)
}

function ReceivedHero({ received, billed, percent, invoiceCount }: { received: number; billed: number; percent: number; invoiceCount: number }) {
	const [whole, decimals] = formatAmount(received).split(".")
	return (
		<HeroCard>
			<Txt v="muted" color={colors.onInkMuted}>
				Total received
			</Txt>
			<HeroAmount whole={whole} decimals={decimals} label={formatMoney(received)} />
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
		</HeroCard>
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
	switch: { flexDirection: "row", gap: 4 },
	switchItem: { minHeight: 32, paddingHorizontal: 14, borderRadius: 16, justifyContent: "center" },
	switchActive: { backgroundColor: "rgba(255,255,255,0.16)" },
	note: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 },
	foot: { flexDirection: "row", marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.onInkFaint },
	footSide: { paddingLeft: 16, borderLeftWidth: 1, borderLeftColor: colors.onInkFaint },
	footValue: { fontFamily: fonts.semibold, fontSize: 16, marginTop: 2 },
	heroFoot: { flexDirection: "row", justifyContent: "space-between", gap: 12, marginTop: 10 },
	tiles: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
	list: { gap: 10 },
	modeDot: { width: 10, height: 10, borderRadius: 5 },
})
