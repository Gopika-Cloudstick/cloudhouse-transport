import { router } from "expo-router"
import { useEffect, useState } from "react"
import { StyleSheet, View } from "react-native"

import { PERMISSIONS } from "@/core/permissions"
import { PAYMENT_MODES } from "@/core/types/api-types"
import type { ExpenseFilters, ExpenseSummary } from "@/core/types/expense-types"
import { formatAmount, formatMoney, plural, todayInput } from "@/core/utils/format"
import { PERIOD_OPTIONS, periodLabel, periodRange } from "@/core/utils/period"
import type { PeriodKey } from "@/core/utils/period"
import { useCategories, useExpenses, useExpenseSummary, useRefreshOnFocus } from "@/hooks/queries"
import { useDebounce } from "@/hooks/use-debounce"
import { useRemembered } from "@/hooks/use-remembered"
import { usePermission } from "@/hooks/use-session"
import { colors } from "@/theme/theme"
import { Button, Chips, IconButton, Row, TextLink } from "@/ui/controls"
import { DateField, SearchBox, SelectField } from "@/ui/fields"
import { Card, ListPage, Screen, StateMessage, TabTitle } from "@/ui/layout"
import { Sheet } from "@/ui/sheet"
import { Txt } from "@/ui/text"
import { ExpenseCard } from "./expense-card"

const DEFAULT_PERIOD: PeriodKey = "this_month"
// the most used ones first, as on the approved screen; every period of the web app is there
const CHIP_ORDER: PeriodKey[] = ["this_month", "today", "this_week", "last_month", "this_year", "all", "custom"]
const PERIOD_CHIPS = CHIP_ORDER.map((value) => ({ value, label: PERIOD_OPTIONS.find((option) => option.value === value)?.label ?? value }))
const MODE_OPTIONS = [{ value: "", label: "All payment modes" }, ...PAYMENT_MODES.map((mode) => ({ value: mode as string, label: mode as string }))]

export function ExpenseListScreen() {
	const canViewAll = usePermission(PERMISSIONS.expenseViewAll)
	const canCreate = usePermission(PERMISSIONS.expenseCreate)
	const canManageCategories = usePermission(PERMISSIONS.expenseCategoryManage)
	const [search, setSearch] = useRemembered<string>("expenses:search", "")
	const [categoryId, setCategoryId] = useRemembered<string>("expenses:category", "")
	const [mode, setMode] = useRemembered<string>("expenses:mode", "")
	const [period, setPeriod] = useRemembered<PeriodKey>("expenses:period", DEFAULT_PERIOD)
	const [from, setFrom] = useRemembered<string>("expenses:from", "")
	const [to, setTo] = useRemembered<string>("expenses:to", "")
	const [filtering, setFiltering] = useState(false)

	const range = periodRange(period, from, to)
	const filters: ExpenseFilters = { search: useDebounce(search).trim(), category_id: categoryId ? Number(categoryId) : undefined, mode, ...range }
	const list = useExpenses(filters)
	const summary = useExpenseSummary(filters, canViewAll)
	const categories = useCategories()
	useRefreshOnFocus(list.query, summary, categories)

	// a deleted category can no longer be filtered by
	const gone = categoryId !== "" && categories.data !== undefined && !categories.data.some((category) => String(category.id) === categoryId)
	useEffect(() => {
		if (gone) setCategoryId("")
	}, [gone, setCategoryId])

	const categoryOptions = [{ value: "", label: "All categories" }, ...(categories.data ?? []).map((category) => ({ value: String(category.id), label: category.is_active ? category.name : `${category.name} (inactive)` }))]
	const chosen = [categoryId && categoryOptions.find((option) => option.value === categoryId)?.label, mode, period === "custom" && periodLabel(period, range)].filter(Boolean)
	const hasFilters = Boolean(search || categoryId || mode || period !== DEFAULT_PERIOD)
	const clearFilters = () => {
		setCategoryId("")
		setMode("")
		setFrom("")
		setTo("")
		if (period === "custom") setPeriod(DEFAULT_PERIOD)
	}

	const header = (
		<>
			<TabTitle
				title="Expenses"
				right={
					<Row style={{ gap: 10 }}>
						{canManageCategories ? <IconButton kind="square" icon="tag" label="Manage categories" onPress={() => router.push("/expenses/categories")} /> : null}
						{canCreate ? <IconButton kind="add" icon="plus" label="Add expense" onPress={() => router.push("/expenses/new")} /> : null}
					</Row>
				}
			/>
			{canViewAll ? <SummaryCard summary={summary.data} period={periodLabel(period, range)} /> : <Txt v="muted">You are seeing the expenses you recorded.</Txt>}
			<View style={styles.search}>
				<View style={{ flex: 1 }}>
					<SearchBox value={search} onChange={setSearch} placeholder="Search description, reference…" />
				</View>
				<IconButton kind="square" icon="filter" label="Filters" marked={chosen.length > 0} onPress={() => setFiltering(true)} />
			</View>
			<Chips
				label="Filter by date"
				options={PERIOD_CHIPS}
				value={period}
				onChange={(next) => {
					setPeriod(next)
					if (next === "custom") setFiltering(true)
				}}
			/>
			{chosen.length > 0 ? (
				<Row>
					<Txt v="caption" style={{ flex: 1 }}>{`Filtered by ${chosen.join(" · ")}`}</Txt>
					<TextLink label="Clear" onPress={clearFilters} />
				</Row>
			) : null}
		</>
	)

	return (
		<Screen>
			<ListPage
				header={header}
				list={list}
				gap={8}
				refresh={() => Promise.all([list.query.refetch(), canViewAll ? summary.refetch() : undefined, categories.refetch()])}
				renderRow={(expense) => <ExpenseCard expense={expense} showCreator={canViewAll} />}
				empty={<StateMessage icon="expenses" text={hasFilters ? "No expenses match these filters" : canCreate ? "No expenses yet. Tap + to record one." : "No expenses yet"} />}
			/>
			{filtering ? (
				<Sheet title="Filters" onClose={() => setFiltering(false)}>
					<SelectField label="Category" value={categoryId} options={categoryOptions} onChange={setCategoryId} />
					<SelectField label="Payment mode" value={mode} options={MODE_OPTIONS} onChange={setMode} />
					<SelectField label="Date" value={period} options={PERIOD_CHIPS} onChange={(value) => setPeriod(value as PeriodKey)} />
					{period === "custom" ? (
						<>
							<DateField label="From" clearable placeholder="Any date" max={to || todayInput()} value={from} onChange={setFrom} />
							<DateField label="To" clearable placeholder="Any date" min={from || undefined} max={todayInput()} value={to} onChange={setTo} />
						</>
					) : null}
					<Row style={{ gap: 10 }}>
						<Button kind="outline" label="Clear" disabled={chosen.length === 0} onPress={clearFilters} style={{ flex: 1 }} />
						<Button label="Show expenses" onPress={() => setFiltering(false)} style={{ flex: 2 }} />
					</Row>
				</Sheet>
			) : null}
		</Screen>
	)
}

/** Totals for the current filters, plus today, this week and this month in Dubai time. */
function SummaryCard({ summary, period }: { summary: ExpenseSummary | undefined; period: string }) {
	const top = summary?.by_category?.[0]
	const share = top && summary && summary.total > 0 ? `, ${Math.round((top.amount / summary.total) * 100)}%` : ""
	const figures = [
		{ label: "Today", value: summary ? formatAmount(summary.today) : "—" },
		{ label: "This week", value: summary ? formatAmount(summary.this_week) : "—" },
		{ label: "Top category", value: top?.label ?? "—" },
	]
	return (
		<Card hero style={{ paddingVertical: 18 }}>
			<Txt v="muted">{summary ? `${period} · ${plural(summary.count, "expense")}` : period}</Txt>
			<Txt v="amountXL" adjustsFontSizeToFit numberOfLines={1} style={{ marginTop: 4, fontSize: 30 }}>
				{summary ? formatMoney(summary.total) : "—"}
			</Txt>
			<View style={styles.figures}>
				{figures.map((figure) => (
					<View key={figure.label} style={{ flex: 1 }}>
						<Txt v="tiny">{figure.label}</Txt>
						<Txt v="amountS" adjustsFontSizeToFit numberOfLines={1} style={{ marginTop: 2 }}>
							{figure.value}
						</Txt>
					</View>
				))}
			</View>
			{top ? (
				<Txt v="caption" style={{ marginTop: 12 }}>
					{`This month ${formatMoney(summary?.this_month ?? 0)} · Biggest category: ${top.label}, ${formatMoney(top.amount)}${share}`}
				</Txt>
			) : null}
		</Card>
	)
}

const styles = StyleSheet.create({
	search: { flexDirection: "row", gap: 10 },
	figures: { flexDirection: "row", gap: 8, marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line },
})
