import { router } from "expo-router"
import { StyleSheet, View } from "react-native"

import { PERMISSIONS } from "@/core/permissions"
import { dueNote, STATUS_FILTERS, statusLabel } from "@/core/rules/invoice-rules"
import type { Invoice } from "@/core/types/invoice-types"
import { formatDate, formatMoney, plural } from "@/core/utils/format"
import { invoiceBalance, paidPercent } from "@/core/utils/invoice-balance"
import { useInvoices, useRefreshOnFocus } from "@/hooks/queries"
import { useDebounce } from "@/hooks/use-debounce"
import { useRemembered } from "@/hooks/use-remembered"
import { usePermission } from "@/hooks/use-session"
import { colors, fonts } from "@/theme/theme"
import { Avatar, Chips, IconButton } from "@/ui/controls"
import { SearchBox } from "@/ui/fields"
import { ListPage, PressCard, Progress, Screen, StateMessage, TabTitle } from "@/ui/layout"
import { Txt } from "@/ui/text"
import { InvoiceStatusPill } from "./invoice-row"

export function InvoiceListScreen() {
	const mayCreate = usePermission(PERMISSIONS.invoiceCreate)
	const [search, setSearch] = useRemembered("invoices:search", "")
	const [status, setStatus] = useRemembered("invoices:status", "")
	const list = useInvoices({ search: useDebounce(search).trim(), status })
	useRefreshOnFocus(list.query)
	const filtered = search !== "" || status !== ""
	return (
		<Screen
			header={
				<TabTitle
					title="Invoices"
					note={list.total > 0 ? plural(list.total, "invoice") : undefined}
					right={mayCreate ? <IconButton kind="add" icon="plus" label="New invoice" onPress={() => router.push("/invoices/new")} /> : undefined}
				/>
			}
		>
			<ListPage
				list={list}
				header={
					<>
						<SearchBox value={search} onChange={setSearch} placeholder="Search invoice, customer or vehicle" />
						<Chips label="Filter by status" options={STATUS_FILTERS} value={status} onChange={setStatus} />
					</>
				}
				renderRow={(invoice) => <InvoiceCard invoice={invoice} />}
				empty={
					<StateMessage
						icon="invoices"
						title="No invoices found"
						text={filtered ? "Try another search or status." : "Invoices you create will appear here."}
						action={filtered ? "Clear filters" : mayCreate ? "New invoice" : undefined}
						onAction={() => {
							if (!filtered) return router.push("/invoices/new")
							setSearch("")
							setStatus("")
						}}
					/>
				}
			/>
		</Screen>
	)
}

function progressNote(invoice: Invoice): { text: string; bad: boolean } {
	const note = dueNote(invoice)
	if (invoice.status === "cancelled" || invoice.status === "closed") return { text: note.text, bad: false }
	if (invoice.status === "paid") return { text: "Paid in full", bad: false }
	if (note.bad) return note
	const due = `Due ${formatDate(invoice.due_date)}`
	return { text: invoice.status === "partial" ? `${paidPercent(invoice)}% paid · ${due}` : due, bad: false }
}

function InvoiceCard({ invoice }: { invoice: Invoice }) {
	const balance = invoiceBalance(invoice)
	const locked = invoice.status === "cancelled" || invoice.status === "closed"
	const company = invoice.customer.company || invoice.customer.name
	const progress = progressNote(invoice)
	return (
		<PressCard
			label={`Invoice ${invoice.invoice_number}, ${company}, ${statusLabel(invoice.status, invoice.is_overdue)}, total ${formatMoney(invoice.total)}, balance ${locked ? "none" : formatMoney(balance)}, ${progress.text}`}
			onPress={() => router.push(`/invoices/${invoice.id}`)}
		>
			<View style={styles.top}>
				<Avatar name={company} />
				<View style={styles.main}>
					<Txt v="strong" numberOfLines={1}>
						{company}
					</Txt>
					<Txt v="caption" numberOfLines={1} style={{ marginTop: 2 }}>
						{[invoice.invoice_number, invoice.vehicle?.vehicle_number].filter(Boolean).join(" · ")}
					</Txt>
				</View>
				<View style={styles.right}>
					<Txt v="amountS">{formatMoney(invoice.total)}</Txt>
					<InvoiceStatusPill invoice={invoice} dot />
				</View>
			</View>
			<View style={styles.bottom}>
				<View style={styles.bar}>
					<Progress percent={locked ? 0 : paidPercent(invoice)} />
				</View>
				<Txt v="caption" numberOfLines={1} color={progress.bad ? colors.danger : colors.textMuted} style={[styles.note, progress.bad && { fontFamily: fonts.semibold }]}>
					{progress.text}
				</Txt>
			</View>
		</PressCard>
	)
}

const styles = StyleSheet.create({
	top: { flexDirection: "row", alignItems: "center", gap: 12 },
	main: { flex: 1, minWidth: 0 },
	right: { alignItems: "flex-end", gap: 4, flexShrink: 0 },
	bottom: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 12 },
	bar: { flex: 1, minWidth: 48 },
	note: { flexShrink: 1, textAlign: "right" },
})
