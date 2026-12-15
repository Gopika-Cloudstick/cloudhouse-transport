import { router } from "expo-router"
import { StyleSheet, View } from "react-native"

import type { DashboardExpenses } from "@/core/types/dashboard-types"
import type { AmountRow, Expense } from "@/core/types/expense-types"
import { formatDate, formatMoney, plural, todayInput } from "@/core/utils/format"
import { PERIOD_OPTIONS } from "@/core/utils/period"
import type { PeriodKey } from "@/core/utils/period"
import { colors } from "@/theme/theme"
import { DonutCard, PairedBars } from "@/ui/charts"
import type { ShareRow } from "@/ui/charts"
import { Chips } from "@/ui/controls"
import { DateField } from "@/ui/fields"
import { Card, ListRow, SectionHeader } from "@/ui/layout"
import { Txt } from "@/ui/text"
import { EmptyRow, StatTile } from "./dashboard-summary"
import { CATEGORY_SLICES, categoryColor, modeColor } from "./palette"

export interface PeriodChoice {
	period: PeriodKey
	from: string
	to: string
	setPeriod: (period: PeriodKey) => void
	setFrom: (value: string) => void
	setTo: (value: string) => void
	/** The chosen period in words. */
	label: string
}

/** The biggest categories, with the rest added up as "Other categories" so the ring stays readable. */
function categoryRows(rows: AmountRow[]): ShareRow[] {
	const largest = rows.slice(0, CATEGORY_SLICES - 1)
	const rest = rows.slice(CATEGORY_SLICES - 1)
	const shown = rest.length === 1 ? rows : largest
	const slices = shown.map((row, index) => ({ key: row.key, label: row.label, amount: row.amount, color: categoryColor(index) }))
	if (rest.length > 1) slices.push({ key: "other", label: `Other categories (${rest.length})`, amount: rest.reduce((sum, row) => sum + row.amount, 0), color: categoryColor(CATEGORY_SLICES - 1) })
	return slices
}

/** Money received minus money spent in a chosen period. Only for users who may see the company's finances. */
export function FinancialOverview({ expenses, choice }: { expenses: DashboardExpenses; choice: PeriodChoice }) {
	const recent = expenses.recent ?? []
	return (
		<>
			<View style={{ marginTop: 8 }}>
				<Txt v="sheetTitle">Financial overview</Txt>
				<Txt v="caption" style={{ marginTop: 2 }}>
					Cash basis: money received minus money spent
				</Txt>
			</View>
			<Chips label="Financial overview period" options={PERIOD_OPTIONS} value={choice.period} onChange={choice.setPeriod} />
			{choice.period === "custom" ? (
				<View style={styles.pair}>
					<View style={styles.half}>
						<DateField label="From date" value={choice.from} onChange={choice.setFrom} max={choice.to || todayInput()} clearable placeholder="Any" />
					</View>
					<View style={styles.half}>
						<DateField label="To date" value={choice.to} onChange={choice.setTo} min={choice.from || undefined} max={todayInput()} clearable placeholder="Any" />
					</View>
				</View>
			) : null}
			<View style={styles.pair}>
				<StatTile icon="expenses" tone="accent" label="Expenses" value={formatMoney(expenses.total)} note={`${choice.label} · ${plural(expenses.count, "expense")}`} />
				<StatTile
					icon="swap"
					tone={expenses.net < 0 ? "danger" : "success"}
					label="Net balance"
					value={formatMoney(expenses.net)}
					note={`Received ${formatMoney(expenses.received_in_period)} − expenses · ${choice.label}`}
					bad={expenses.net < 0}
				/>
			</View>
			<View style={styles.pair}>
				<StatTile icon="clock" tone="neutral" label="Today's expenses" value={formatMoney(expenses.today)} note="Recorded for today" />
				<StatTile icon="calendar" tone="neutral" label="This month" value={formatMoney(expenses.this_month)} note="Expenses this month so far" />
			</View>
			<PairedBars
				title="Received vs expenses"
				series={[
					{ label: "Received", color: colors.accent },
					{ label: "Expenses", color: colors.ink },
				]}
				months={(expenses.monthly ?? []).map((row) => ({ month: row.month, values: [row.received, row.expenses] }))}
			/>
			<DonutCard title="Expenses by category" subtitle={choice.label} centerLabel="spent" emptyMessage="No expenses in this period" rows={categoryRows(expenses.by_category ?? [])} />
			<SectionHeader title="Recent expenses" action="View all" onAction={() => router.navigate("/expenses")} />
			<Card padded={false}>{recent.length === 0 ? <EmptyRow text="No expenses yet" /> : recent.map((expense, index) => <ExpenseLine key={expense.id} expense={expense} first={index === 0} />)}</Card>
			<DonutCard
				title="Expenses by payment mode"
				subtitle={choice.label}
				centerLabel="spent"
				emptyMessage="No expenses in this period"
				rows={(expenses.by_mode ?? []).map((row) => ({ key: row.key, label: row.label, amount: row.amount, color: modeColor(row.key) }))}
			/>
		</>
	)
}

function ExpenseLine({ expense, first }: { expense: Expense; first: boolean }) {
	const details = [expense.category_name, expense.mode, formatDate(expense.expense_date), expense.created_by_name].filter(Boolean).join(" · ")
	return (
		<ListRow first={first} onPress={() => router.push(`/expenses/${expense.id}`)} label={`${expense.description}, ${formatMoney(expense.amount)} spent, ${details}`}>
			<View style={[styles.modeDot, { backgroundColor: modeColor(expense.mode) }]} />
			<View style={{ flex: 1 }}>
				<Txt v="strong" numberOfLines={1}>
					{expense.description}
				</Txt>
				<Txt v="caption" numberOfLines={2} style={{ marginTop: 2 }}>
					{details}
				</Txt>
			</View>
			<Txt v="amountS">{`− ${formatMoney(expense.amount)}`}</Txt>
		</ListRow>
	)
}

const styles = StyleSheet.create({
	pair: { flexDirection: "row", gap: 12 },
	half: { flex: 1 },
	modeDot: { width: 10, height: 10, borderRadius: 5 },
})
