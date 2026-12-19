import { useState } from "react"
import { StyleSheet, View } from "react-native"

import type { Dashboard } from "@/core/types/dashboard-types"
import type { AmountRow } from "@/core/types/expense-types"
import { colors } from "@/theme/theme"
import { DonutCard, PairedBars } from "@/ui/charts"
import type { ShareRow } from "@/ui/charts"
import { SectionHeader } from "@/ui/layout"
import { Txt } from "@/ui/text"
import { TabSwitch } from "./dashboard-parts"
import type { PeriodChoice } from "./dashboard-parts"
import { CATEGORY_SLICES, categoryColor, modeColor } from "./palette"

type Trend = "billed" | "spending"
type Split = "received" | "category" | "mode"

/** The biggest categories, with the rest added up as "Other categories" so the ring stays readable. */
function categoryRows(rows: AmountRow[]): ShareRow[] {
	const largest = rows.slice(0, CATEGORY_SLICES - 1)
	const rest = rows.slice(CATEGORY_SLICES - 1)
	const shown = rest.length === 1 ? rows : largest
	const slices = shown.map((row, index) => ({ key: row.key, label: row.label, amount: row.amount, color: categoryColor(index) }))
	if (rest.length > 1) slices.push({ key: "other", label: `Other categories (${rest.length})`, amount: rest.reduce((sum, row) => sum + row.amount, 0), color: categoryColor(CATEGORY_SLICES - 1) })
	return slices
}

/** The month-by-month chart and the breakdown ring, each with a switch, below the recent records. */
export function Insights({ data, choice }: { data: Dashboard; choice: PeriodChoice }) {
	const [trend, setTrend] = useState<Trend>("billed")
	const [split, setSplit] = useState<Split>("received")
	const expenses = data.expenses
	const trends = [{ value: "billed" as const, label: "Billed" }, ...(expenses ? [{ value: "spending" as const, label: "Spending" }] : [])]
	const splits = [
		{ value: "received" as const, label: "Received" },
		...(expenses
			? [
					{ value: "category" as const, label: "By category" },
					{ value: "mode" as const, label: "By mode" },
				]
			: []),
	]
	const showTrend = expenses && trend === "spending" ? "spending" : "billed"
	const showSplit = expenses ? split : "received"
	return (
		<>
			<SectionHeader title="Insights" right={<Txt v="caption">{choice.label}</Txt>} />
			<View style={styles.block}>
				{trends.length > 1 ? <TabSwitch tabs={trends} value={showTrend} onChange={setTrend} /> : null}
				{showTrend === "spending" && expenses ? (
					<PairedBars
						title="Received vs expenses"
						series={[
							{ label: "Received", color: colors.ink },
							{ label: "Expenses", color: colors.brandMagenta },
						]}
						months={(expenses.monthly ?? []).map((row) => ({ month: row.month, values: [row.received, row.expenses] }))}
					/>
				) : (
					<PairedBars
						title="Billed vs received"
						series={[
							{ label: "Billed", color: colors.chartBilled },
							{ label: "Received", color: colors.ink },
						]}
						months={(data.monthly ?? []).map((row) => ({ month: row.month, values: [row.billed, row.received] }))}
					/>
				)}
			</View>
			<View style={styles.block}>
				{splits.length > 1 ? <TabSwitch tabs={splits} value={showSplit} onChange={setSplit} /> : null}
				{showSplit === "category" && expenses ? (
					<DonutCard title="Expenses by category" subtitle={choice.label} centerLabel="spent" emptyMessage="No expenses in this period" rows={categoryRows(expenses.by_category ?? [])} />
				) : showSplit === "mode" && expenses ? (
					<DonutCard
						title="Expenses by payment mode"
						subtitle={choice.label}
						centerLabel="spent"
						emptyMessage="No expenses in this period"
						rows={(expenses.by_mode ?? []).map((row) => ({ key: row.key, label: row.label, amount: row.amount, color: modeColor(row.key) }))}
					/>
				) : (
					<DonutCard
						title="Payment modes"
						subtitle="By amount received"
						centerLabel="received"
						emptyMessage="No payments yet"
						rows={(data.modes ?? []).map((row) => ({ key: row.mode, label: row.mode, amount: row.amount, color: modeColor(row.mode) }))}
					/>
				)}
			</View>
		</>
	)
}

const styles = StyleSheet.create({
	block: { gap: 10 },
})
