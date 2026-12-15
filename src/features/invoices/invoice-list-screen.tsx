import { router } from "expo-router"
import { View } from "react-native"

import { PERMISSIONS } from "@/core/permissions"
import { dueNote, STATUS_FILTERS, statusLabel } from "@/core/rules/invoice-rules"
import type { Invoice } from "@/core/types/invoice-types"
import { formatDate, formatMoney } from "@/core/utils/format"
import { invoiceBalance } from "@/core/utils/invoice-balance"
import { useInvoices, useRefreshOnFocus } from "@/hooks/queries"
import { useDebounce } from "@/hooks/use-debounce"
import { useRemembered } from "@/hooks/use-remembered"
import { usePermission } from "@/hooks/use-session"
import { colors, fonts } from "@/theme/theme"
import { Chips, IconButton, Row } from "@/ui/controls"
import { SearchBox } from "@/ui/fields"
import { ListPage, PressCard, Screen, StateMessage, TabTitle } from "@/ui/layout"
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
		<Screen>
			<ListPage
				list={list}
				header={
					<>
						<TabTitle title="Invoices" right={mayCreate ? <IconButton kind="add" icon="plus" label="New invoice" onPress={() => router.push("/invoices/new")} /> : undefined} />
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

function InvoiceCard({ invoice }: { invoice: Invoice }) {
	const locked = invoice.status === "cancelled" || invoice.status === "closed"
	const balance = invoiceBalance(invoice)
	const note = dueNote(invoice)
	const company = invoice.customer.company || invoice.customer.name
	const contact = invoice.customer.company && invoice.customer.name !== invoice.customer.company ? invoice.customer.name : ""
	const balanceColor = locked ? colors.textMuted : balance <= 0 ? colors.success : invoice.is_overdue ? colors.danger : colors.ink
	const balanceText = locked ? "—" : formatMoney(balance)
	return (
		<PressCard
			label={`Invoice ${invoice.invoice_number}, ${company}, ${statusLabel(invoice.status, invoice.is_overdue)}, total ${formatMoney(invoice.total)}, balance ${locked ? "none" : balanceText}, ${note.text}`}
			onPress={() => router.push(`/invoices/${invoice.id}`)}
		>
			<Row>
				<Txt v="label" style={{ fontFamily: fonts.bold, flexShrink: 1 }} numberOfLines={1}>
					{invoice.invoice_number}
				</Txt>
				<InvoiceStatusPill invoice={invoice} />
			</Row>
			<Txt v="name" numberOfLines={1} style={{ marginTop: 6 }}>
				{company}
			</Txt>
			<Txt v="caption" numberOfLines={1} style={{ marginTop: 2 }}>
				{[contact, invoice.vehicle?.vehicle_number, "Issued " + formatDate(invoice.issue_date)].filter(Boolean).join(" · ")}
			</Txt>
			<Txt v="caption" color={note.bad ? colors.danger : colors.textMuted} style={note.bad ? { fontFamily: fonts.semibold } : undefined}>
				{locked || invoice.status === "paid" ? note.text : `Due ${formatDate(invoice.due_date)} · ${note.text}`}
			</Txt>
			<View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: 12, marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.line }}>
				<Txt v="amount">{formatMoney(invoice.total)}</Txt>
				<Txt v="caption">
					Balance{" "}
					<Txt v="caption" color={balanceColor} style={{ fontFamily: fonts.bold }}>
						{balanceText}
					</Txt>
				</Txt>
			</View>
		</PressCard>
	)
}
