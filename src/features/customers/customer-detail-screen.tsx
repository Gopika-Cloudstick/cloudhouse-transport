import { useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { StyleSheet, View } from "react-native"

import { PERMISSIONS } from "@/core/permissions"
import { vehicleService } from "@/core/services/vehicleService"
import type { Customer } from "@/core/types/customer-types"
import type { Vehicle } from "@/core/types/vehicle-types"
import { confirmAction } from "@/core/utils/confirm"
import { getErrorMessage } from "@/core/utils/error"
import { customerPersonName, formatMoney, plural } from "@/core/utils/format"
import { invoiceBalance } from "@/core/utils/invoice-balance"
import { sumMoney } from "@/core/utils/invoice-calc"
import { showToast } from "@/core/utils/toast"
import { InvoiceRow } from "@/features/invoices/invoice-row"
import { useCustomer, useCustomerInvoices, useRefreshOnFocus, useVehicles } from "@/hooks/queries"
import { refreshAfter } from "@/hooks/query-client"
import { leave } from "@/hooks/use-form-save"
import { usePermission, useUserId } from "@/hooks/use-session"
import { colors } from "@/theme/theme"
import { Avatar, Button, IconButton, IconTile, Pill } from "@/ui/controls"
import { BackHeader, Card, DetailRow, ListRow, QueryGate, Screen, ScrollPage, SectionHeader, StaleNotice } from "@/ui/layout"
import { ActionSheet } from "@/ui/sheet"
import type { Action } from "@/ui/sheet"
import { Txt } from "@/ui/text"
import { useCustomerActions } from "./customer-actions"
import { VehicleSheet } from "./vehicle-sheet"

/** Long histories start folded, so the page opens quickly. */
const FIRST_INVOICES = 20

export function CustomerDetailScreen() {
	const customerId = Number(useLocalSearchParams<{ customerId: string }>().customerId)
	const query = useCustomer(customerId)
	const vehicles = useVehicles(customerId)
	const invoices = useCustomerInvoices(customerId)
	useRefreshOnFocus(query, vehicles, invoices)
	const actionsFor = useCustomerActions(leave)
	const [menuOpen, setMenuOpen] = useState(false)
	const customer = query.data
	const actions = customer ? actionsFor(customer) : []

	return (
		<Screen header={<BackHeader title="Customer" right={actions.length > 0 ? <IconButton icon="more" label="More actions" onPress={() => setMenuOpen(true)} /> : undefined} />}>
			<QueryGate query={query} notFound="This customer no longer exists">
				{() =>
					customer ? (
						<ScrollPage refresh={() => Promise.all([query.refetch(), vehicles.refetch(), invoices.refetch()])}>
							<StaleNotice query={query} />
							<DetailsCard customer={customer} />
							<VehicleSection customerId={customer.id} query={vehicles} />
							<InvoiceSection query={invoices} />
						</ScrollPage>
					) : null
				}
			</QueryGate>
			{menuOpen && customer ? <ActionSheet title={customer.company || customer.name} actions={actions} onClose={() => setMenuOpen(false)} /> : null}
		</Screen>
	)
}

function DetailsCard({ customer }: { customer: Customer }) {
	const title = customer.company || customer.name
	const person = customerPersonName(customer)
	return (
		<Card>
			<View style={styles.head}>
				<Avatar name={title} />
				<View style={{ flex: 1, gap: 4 }}>
					<Txt v="name" numberOfLines={2}>
						{title}
					</Txt>
					{person ? <Txt v="muted">{person}</Txt> : null}
				</View>
				{customer.is_active ? null : <Pill label="Inactive" tone="neutral" />}
			</View>
			<View style={styles.rows}>
				<DetailRow label="Contact" value={customer.name || "—"} />
				<DetailRow label="Phone" value={customer.phone || "—"} />
				<DetailRow label="Email" value={customer.email || "—"} />
				<DetailRow label="Country" value={customer.country || "—"} />
				<DetailRow label="TRN" value={customer.tax_id || "—"} />
				<DetailRow label="Address" value={customer.address || "—"} />
				<DetailRow label="Notes" value={customer.notes || "—"} />
			</View>
		</Card>
	)
}

function VehicleSection({ customerId, query }: { customerId: number; query: ReturnType<typeof useVehicles> }) {
	const userId = useUserId()
	const canEdit = usePermission(PERMISSIONS.customerEdit)
	const canDelete = usePermission(PERMISSIONS.customerDelete)
	const [editing, setEditing] = useState<Vehicle | "new" | null>(null)
	const [menu, setMenu] = useState<Vehicle | null>(null)
	const vehicles = query.data ?? []

	const remove = async (vehicle: Vehicle) => {
		if (!(await confirmAction({ title: "Delete vehicle", message: `Delete vehicle ${vehicle.vehicle_number}?`, confirmLabel: "Delete", danger: true }))) return
		try {
			await vehicleService.remove(userId, customerId, vehicle.id)
			showToast(`Vehicle ${vehicle.vehicle_number} deleted`)
		} catch (error) {
			showToast(getErrorMessage(error), "error")
		}
		void refreshAfter("customers")
	}

	const actions = (vehicle: Vehicle): (Action | false)[] => [
		canEdit && { label: "Edit", icon: "edit", onPress: () => setEditing(vehicle) },
		canDelete && { label: "Delete", icon: "trash", danger: true, onPress: () => void remove(vehicle) },
	]

	return (
		<>
			<SectionHeader title={query.data ? `Vehicles (${vehicles.length})` : "Vehicles"} action={canEdit ? "Add vehicles" : undefined} onAction={() => setEditing("new")} />
			<Card padded={false}>
				<QueryGate query={query}>
					{() =>
						vehicles.length === 0 ? (
							<Txt v="muted" align="center" style={styles.empty}>
								No vehicles added for this customer yet
							</Txt>
						) : (
							vehicles.map((vehicle, index) => (
								<ListRow key={vehicle.id} first={index === 0}>
									<IconTile icon="truck" tone="accent" />
									<View style={{ flex: 1 }}>
										<Txt v="strong">{vehicle.vehicle_number}</Txt>
										<Txt v="caption" style={{ marginTop: 2 }}>
											{[vehicle.vehicle_type, vehicle.model].filter(Boolean).join(" · ") || "—"}
										</Txt>
									</View>
									{canEdit || canDelete ? (
										// pull the 44pt touch target out so the dots line up with the card's right edge, like the invoice amounts
										<View style={styles.rowMenu}>
											<IconButton kind="plain" icon="more" color={colors.textMuted} label={`More actions for ${vehicle.vehicle_number}`} onPress={() => setMenu(vehicle)} />
										</View>
									) : null}
								</ListRow>
							))
						)
					}
				</QueryGate>
			</Card>
			{menu ? <ActionSheet title={menu.vehicle_number} actions={actions(menu)} onClose={() => setMenu(null)} /> : null}
			{editing ? <VehicleSheet customerId={customerId} vehicle={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} /> : null}
		</>
	)
}

function InvoiceSection({ query }: { query: ReturnType<typeof useCustomerInvoices> }) {
	const [showAll, setShowAll] = useState(false)
	const invoices = query.data ?? []
	const outstanding = sumMoney(invoices.map(invoiceBalance))
	const shown = showAll ? invoices : invoices.slice(0, FIRST_INVOICES)
	return (
		<>
			<SectionHeader title={query.data ? `Invoices (${invoices.length})` : "Invoices"} right={outstanding > 0 ? <Txt v="caption">{`Balance ${formatMoney(outstanding)}`}</Txt> : undefined} />
			<Card padded={false}>
				<QueryGate query={query}>
					{() =>
						invoices.length === 0 ? (
							<Txt v="muted" align="center" style={styles.empty}>
								No invoices for this customer yet
							</Txt>
						) : (
							shown.map((invoice, index) => <InvoiceRow key={invoice.id} invoice={invoice} first={index === 0} byNumber />)
						)
					}
				</QueryGate>
			</Card>
			{shown.length < invoices.length ? <Button small kind="outline" label={`Show all ${plural(invoices.length, "invoice")}`} onPress={() => setShowAll(true)} /> : null}
		</>
	)
}

const styles = StyleSheet.create({
	head: { flexDirection: "row", alignItems: "center", gap: 12 },
	rows: { marginTop: 14, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.line },
	empty: { paddingVertical: 24 },
	rowMenu: { marginRight: -12 },
})
