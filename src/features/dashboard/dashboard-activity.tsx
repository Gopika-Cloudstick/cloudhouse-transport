import { router } from "expo-router"
import { useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import type { ReactNode } from "react"

import type { Dashboard } from "@/core/types/dashboard-types"
import type { Expense } from "@/core/types/expense-types"
import type { PaymentRow } from "@/core/types/payment-types"
import { formatDate, formatMoney } from "@/core/utils/format"
import { categoryLook } from "@/features/expenses/expense-card"
import { InvoiceStatusPill } from "@/features/invoices/invoice-row"
import type { Invoice } from "@/core/types/invoice-types"
import { colors } from "@/theme/theme"
import { Avatar, IconTile } from "@/ui/controls"
import type { IconName } from "@/ui/icon"
import { Card } from "@/ui/layout"
import { Txt } from "@/ui/text"
import { EmptyRow, TabSwitch } from "./dashboard-parts"

type Feed = "invoices" | "payments" | "expenses"

const MODE_ICONS: Record<string, IconName> = { Cash: "cash", UPI: "upi", Card: "card", "Bank Transfer": "bank" }

interface ActivityRowProps {
	first: boolean
	lead: ReactNode
	title: string
	subtitle: string
	amount: string
	amountColor?: string
	trailing: ReactNode
	label: string
	onPress: () => void
}

/** One record on the dashboard: icon, two lines of text and the amount with a small note under it. */
function ActivityRow({ first, lead, title, subtitle, amount, amountColor, trailing, label, onPress }: ActivityRowProps) {
	return (
		<Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.row, !first && styles.divider, pressed && { opacity: 0.6 }]}>
			{lead}
			<View style={styles.main}>
				<Txt v="strong" numberOfLines={1}>
					{title}
				</Txt>
				<Txt v="caption" numberOfLines={1} style={{ marginTop: 3 }}>
					{subtitle}
				</Txt>
			</View>
			<View style={styles.right}>
				<Txt v="amountS" color={amountColor}>
					{amount}
				</Txt>
				{trailing}
			</View>
		</Pressable>
	)
}

function InvoiceActivity({ invoice, first }: { invoice: Invoice; first: boolean }) {
	const customer = invoice.customer?.company || invoice.customer?.name || ""
	return (
		<ActivityRow
			first={first}
			lead={<Avatar name={customer} />}
			title={customer}
			subtitle={[invoice.invoice_number, invoice.vehicle?.vehicle_number].filter(Boolean).join(" · ")}
			amount={formatMoney(invoice.total)}
			trailing={<InvoiceStatusPill invoice={invoice} dot />}
			label={`Invoice ${invoice.invoice_number}, ${customer}, ${formatMoney(invoice.total)}`}
			onPress={() => router.push(`/invoices/${invoice.id}`)}
		/>
	)
}

function PaymentActivity({ payment, first }: { payment: PaymentRow; first: boolean }) {
	return (
		<ActivityRow
			first={first}
			lead={<IconTile icon={MODE_ICONS[payment.mode] ?? "cash"} tone="success" round />}
			title={payment.customer_name}
			subtitle={`${payment.invoice_number} · ${payment.mode}`}
			amount={`+ ${formatMoney(payment.amount)}`}
			amountColor={colors.success}
			trailing={<Txt v="caption">{formatDate(payment.paid_on)}</Txt>}
			label={`${payment.customer_name}, ${formatMoney(payment.amount)} received by ${payment.mode}, ${formatDate(payment.paid_on)}, invoice ${payment.invoice_number}`}
			onPress={() => router.push(`/invoices/${payment.invoice_id}`)}
		/>
	)
}

function ExpenseActivity({ expense, first }: { expense: Expense; first: boolean }) {
	const look = categoryLook(expense.category_name)
	return (
		<ActivityRow
			first={first}
			lead={<IconTile icon={look.icon} tone={look.tone} round />}
			title={expense.description}
			subtitle={`${expense.category_name} · ${formatDate(expense.expense_date)}`}
			amount={`− ${formatMoney(expense.amount)}`}
			trailing={<Txt v="caption">{expense.mode}</Txt>}
			label={`${expense.description}, ${formatMoney(expense.amount)} spent, ${expense.category_name}, ${formatDate(expense.expense_date)}`}
			onPress={() => router.push(`/expenses/${expense.id}`)}
		/>
	)
}

/** The latest two records, with a switch between invoices, payments and expenses. */
export function RecentCard({ data }: { data: Dashboard }) {
	const [feed, setFeed] = useState<Feed>("invoices")
	const tabs: { value: Feed; label: string }[] = [{ value: "invoices", label: "Invoices" }, { value: "payments", label: "Payments" }, ...(data.expenses ? [{ value: "expenses" as const, label: "Expenses" }] : [])]
	const invoices = (data.recent_invoices ?? []).slice(0, 2)
	const payments = (data.recent_payments ?? []).slice(0, 2)
	const expenses = (data.expenses?.recent ?? []).slice(0, 2)
	// payments have no list of their own: they live on their invoices
	const link = feed === "expenses" ? "/expenses" : "/invoices"
	const linkLabel = feed === "expenses" ? "View all expenses" : "View all invoices"
	return (
		<Card style={styles.card}>
			<View style={styles.head}>
				<Txt v="section">Recent activity</Txt>
				<Pressable accessibilityRole="button" accessibilityLabel={linkLabel} hitSlop={10} onPress={() => router.navigate(link)} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
					<Txt v="label" color={colors.accent}>
						View all
					</Txt>
				</Pressable>
			</View>
			<TabSwitch tabs={tabs} value={feed} onChange={setFeed} />
			<View>
				{feed === "invoices" ? invoices.length === 0 ? <EmptyRow text="No invoices yet" /> : invoices.map((invoice, index) => <InvoiceActivity key={invoice.id} invoice={invoice} first={index === 0} />) : null}
				{feed === "payments" ? payments.length === 0 ? <EmptyRow text="No payments yet" /> : payments.map((payment, index) => <PaymentActivity key={payment.id} payment={payment} first={index === 0} />) : null}
				{feed === "expenses" ? expenses.length === 0 ? <EmptyRow text="No expenses yet" /> : expenses.map((expense, index) => <ExpenseActivity key={expense.id} expense={expense} first={index === 0} />) : null}
			</View>
		</Card>
	)
}

const styles = StyleSheet.create({
	card: { gap: 14, paddingVertical: 18, paddingHorizontal: 18 },
	head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14, minHeight: 68 },
	divider: { borderTopWidth: 1, borderTopColor: colors.line },
	main: { flex: 1, minWidth: 0 },
	right: { alignItems: "flex-end", gap: 4, flexShrink: 0 },
})
