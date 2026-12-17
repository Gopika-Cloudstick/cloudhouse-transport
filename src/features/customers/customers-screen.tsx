import { router } from "expo-router"
import { useState } from "react"
import { StyleSheet, View } from "react-native"

import { PERMISSIONS } from "@/core/permissions"
import type { Customer } from "@/core/types/customer-types"
import { customerPersonName, formatMoney } from "@/core/utils/format"
import { useCustomers, useRefreshOnFocus } from "@/hooks/queries"
import { useDebounce } from "@/hooks/use-debounce"
import { useRemembered } from "@/hooks/use-remembered"
import { usePermission } from "@/hooks/use-session"
import { colors } from "@/theme/theme"
import { Avatar, Chips, IconButton, Pill, Row } from "@/ui/controls"
import { SearchBox } from "@/ui/fields"
import { ListPage, PressCard, Screen, StateMessage, TabTitle } from "@/ui/layout"
import { ActionSheet } from "@/ui/sheet"
import { Txt } from "@/ui/text"
import { useCustomerActions } from "./customer-actions"

const ACTIVE_OPTIONS = [
	{ value: "", label: "All" },
	{ value: "true", label: "Active" },
	{ value: "false", label: "Inactive" },
]

export function CustomersScreen() {
	const canCreate = usePermission(PERMISSIONS.customerCreate)
	const [search, setSearch] = useRemembered<string>("customers:search", "")
	const [isActive, setIsActive] = useRemembered<string>("customers:status", "")
	const list = useCustomers({ search: useDebounce(search), is_active: isActive })
	useRefreshOnFocus(list.query)
	const actionsFor = useCustomerActions()
	const [menu, setMenu] = useState<Customer | null>(null)
	const add = () => router.push("/customers/new")
	const filtered = search !== "" || isActive !== ""

	return (
		<Screen header={<TabTitle title="Customers" right={canCreate ? <IconButton kind="add" icon="plus" label="Add customer" onPress={add} /> : undefined} />}>
			<ListPage
				list={list}
				header={
					<>
						<SearchBox value={search} onChange={setSearch} placeholder="Search customers" />
						<Chips label="Filter by status" options={ACTIVE_OPTIONS} value={isActive} onChange={setIsActive} />
					</>
				}
				renderRow={(customer) => <CustomerCard customer={customer} hasMenu={actionsFor(customer).length > 0} onMenu={() => setMenu(customer)} />}
				empty={<StateMessage icon="customers" text="No customers found" action={canCreate && !filtered ? "Add customer" : undefined} onAction={add} />}
			/>
			{menu ? <ActionSheet title={menu.company || menu.name} actions={actionsFor(menu)} onClose={() => setMenu(null)} /> : null}
		</Screen>
	)
}

function CustomerCard({ customer, hasMenu, onMenu }: { customer: Customer; hasMenu: boolean; onMenu: () => void }) {
	const title = customer.company || customer.name
	const person = customerPersonName(customer)
	const outstanding = (customer.outstanding ?? []).map((row) => formatMoney(row.amount, row.currency)).join(", ")
	const details = [customer.country, customer.tax_id ? `TRN ${customer.tax_id}` : ""].filter(Boolean).join(" · ")
	const contact = [customer.phone, customer.email].filter(Boolean).join(" · ")
	return (
		<View>
			<PressCard onPress={() => router.push(`/customers/${customer.id}`)} label={[title, person, contact, customer.is_active ? "Active" : "Inactive", `Outstanding ${outstanding || "none"}`].filter(Boolean).join(", ")}>
				<View style={[styles.top, hasMenu && { paddingRight: 36 }]}>
					<Avatar name={title} />
					<View style={styles.main}>
						<Txt v="name" numberOfLines={1}>
							{title}
						</Txt>
						{person ? (
							<Txt v="caption" numberOfLines={1} style={{ marginTop: 2 }}>
								{person}
							</Txt>
						) : null}
					</View>
				</View>
				{contact ? (
					<Txt v="caption" numberOfLines={1} style={[styles.indent, { marginTop: 10 }]}>
						{contact}
					</Txt>
				) : null}
				{details ? (
					<Txt v="caption" numberOfLines={1} style={[styles.indent, { marginTop: 2 }]}>
						{details}
					</Txt>
				) : null}
				<Row style={styles.bottom}>
					<Pill label={customer.is_active ? "Active" : "Inactive"} tone={customer.is_active ? "success" : "neutral"} />
					<Txt v="caption" align="right" style={{ flexShrink: 1 }}>
						Outstanding <Txt v="amountS">{outstanding || "—"}</Txt>
					</Txt>
				</Row>
			</PressCard>
			{hasMenu ? (
				<View style={styles.menu}>
					<IconButton kind="plain" icon="more" color={colors.textMuted} label={`More actions for ${title}`} onPress={onMenu} />
				</View>
			) : null}
		</View>
	)
}

const styles = StyleSheet.create({
	top: { flexDirection: "row", alignItems: "center", gap: 12 },
	main: { flex: 1, minWidth: 0 },
	// lines under the name start where the name starts: avatar width 40 plus the 12 gap
	indent: { marginLeft: 52 },
	bottom: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.line },
	menu: { position: "absolute", top: 11, right: 6 },
})
