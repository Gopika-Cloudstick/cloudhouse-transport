import { Pressable, StyleSheet, View } from "react-native"

import type { Dashboard, DashboardExpenses } from "@/core/types/dashboard-types"
import { formatAmount, formatMoney, plural, currencyCode } from "@/core/utils/format"
import type { PeriodKey } from "@/core/utils/period"
import { colors, fonts } from "@/theme/theme"
import { Icon } from "@/ui/icon"
import { HeroAmount, HeroCard } from "@/ui/hero"
import { Card, Progress } from "@/ui/layout"
import { Txt } from "@/ui/text"
import type { PeriodChoice } from "./dashboard-parts"

const QUICK_PERIODS: { value: PeriodKey; label: string }[] = [
	{ value: "today", label: "Today" },
	{ value: "this_month", label: "This month" },
	{ value: "six_months", label: "6 months" },
]

function invoicePercent(data: Dashboard): number {
	const { totals } = data
	return totals.total_billed > 0 ? Math.round((totals.received / totals.total_billed) * 100) : 0
}

/** The hero card at the top of the dashboard. */
export function DashboardHero({ data, choice }: { data: Dashboard; choice: PeriodChoice }) {
	const { totals } = data
	return data.expenses ? <NetHero expenses={data.expenses} choice={choice} /> : <ReceivedHero received={totals.received} billed={totals.total_billed} percent={invoicePercent(data)} invoiceCount={totals.invoice_count} />
}

/** One card for the invoice figures: how much of the billed amount is collected, and what is still open. */
export function CollectionCard({ data }: { data: Dashboard }) {
	const { totals } = data
	const percent = invoicePercent(data)
	return (
		<Card style={styles.collect}>
			<View style={styles.collectTop}>
				<View style={{ flex: 1 }}>
					<Txt v="section">Collection</Txt>
					<Txt v="caption" style={{ marginTop: 2 }}>{`${plural(totals.invoice_count, "invoice")} collected`}</Txt>
				</View>
				<Txt v="amountL" color={colors.success}>{`${percent}%`}</Txt>
			</View>
			<Progress percent={percent} />
			<View style={styles.figures}>
				<Figure label="Billed" value={formatMoney(totals.total_billed)} />
				<Figure label="Outstanding" value={formatMoney(totals.outstanding)} divider />
				<Figure label="Overdue" value={formatMoney(totals.overdue)} divider bad={totals.overdue > 0} />
			</View>
		</Card>
	)
}

function Figure({ label, value, divider = false, bad = false }: { label: string; value: string; divider?: boolean; bad?: boolean }) {
	return (
		<View accessible accessibilityLabel={`${label}, ${value}`} style={[styles.figure, divider && styles.figureDivider]}>
			<Txt v="caption">{label}</Txt>
			<Txt v="amountS" numberOfLines={1} adjustsFontSizeToFit color={bad ? colors.danger : colors.ink} style={{ marginTop: 2 }}>
				{value.replace(currencyCode() + " ", "")}
			</Txt>
		</View>
	)
}

/** Money received minus money spent in the chosen period. For users who may see the company's finances. */
function NetHero({ expenses, choice }: { expenses: DashboardExpenses; choice: PeriodChoice }) {
	const [whole, decimals] = formatAmount(expenses.net).split(".")
	const behind = expenses.net < 0
	return (
		<HeroCard>
			<View accessibilityRole="radiogroup" accessibilityLabel="Period" style={styles.switch}>
				{QUICK_PERIODS.map((option) => {
					const active = option.value === choice.period
					return (
						<Pressable
							key={option.value}
							accessibilityRole="radio"
							accessibilityState={{ checked: active }}
							hitSlop={{ top: 6, bottom: 6 }}
							onPress={() => choice.setPeriod(option.value)}
							style={[styles.switchItem, active && styles.switchActive]}
						>
							<Txt v="label" color={active ? "#FFFFFF" : colors.onInkMuted}>
								{option.label}
							</Txt>
						</Pressable>
					)
				})}
			</View>
			<Txt v="muted" color={colors.onInkMuted} style={{ marginTop: 14 }}>{`Net balance · ${choice.label}`}</Txt>
			<HeroAmount whole={whole} decimals={decimals} label={`Net balance ${formatMoney(expenses.net)}, ${choice.label}`} />
			<View style={styles.note}>
				<Icon name="trendUp" size={14} strokeWidth={2.4} color={behind ? colors.onInkBad : colors.onInkGood} />
				<Txt v="label" color={behind ? colors.onInkBad : colors.onInkGood}>
					{behind ? "Spent more than received" : "Received minus expenses"}
				</Txt>
			</View>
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

const styles = StyleSheet.create({
	switch: { flexDirection: "row", gap: 4 },
	switchItem: {
		minHeight: 32,
		paddingHorizontal: 14,
		borderRadius: 16,
		justifyContent: "center",
	},
	switchActive: { backgroundColor: "rgba(255,255,255,0.16)" },
	note: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 },
	foot: {
		flexDirection: "row",
		marginTop: 14,
		paddingTop: 12,
		borderTopWidth: 1,
		borderTopColor: colors.onInkFaint,
	},
	footSide: {
		paddingLeft: 16,
		borderLeftWidth: 1,
		borderLeftColor: colors.onInkFaint,
	},
	footValue: { fontFamily: fonts.semibold, fontSize: 16, marginTop: 2 },
	heroFoot: {
		flexDirection: "row",
		justifyContent: "space-between",
		gap: 12,
		marginTop: 10,
	},
	list: { gap: 10 },
	collect: { gap: 12, paddingVertical: 16, paddingHorizontal: 18 },
	collectTop: { flexDirection: "row", alignItems: "center", gap: 12 },
	figures: { flexDirection: "row" },
	figure: { flex: 1 },
	figureDivider: {
		paddingLeft: 14,
		borderLeftWidth: 1,
		borderLeftColor: colors.line,
	},
})
