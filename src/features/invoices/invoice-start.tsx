import { router } from "expo-router"
import { useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"

import { PERMISSIONS } from "@/core/permissions"
import type { Customer } from "@/core/types/customer-types"
import type { Vehicle } from "@/core/types/vehicle-types"
import { getErrorMessage } from "@/core/utils/error"
import { customerLabel } from "@/core/utils/format"
import { VehicleSheet } from "@/features/customers/vehicle-sheet"
import { useVehicles } from "@/hooks/queries"
import { usePermission } from "@/hooks/use-session"
import { colors } from "@/theme/theme"
import { Button } from "@/ui/controls"
import { Field, SelectField } from "@/ui/fields"
import { Icon } from "@/ui/icon"
import { FormPage, Notice } from "@/ui/layout"
import { Txt } from "@/ui/text"

export interface InvoiceStartChoice {
	customer: Customer
	vehicle: Vehicle
	vatIncluded: boolean
}

interface Props {
	customers: Customer[]
	/** Filled in when the user comes back to change something, or comes from a customer's page. */
	initial?: { customerId?: number; vehicleId?: number; vatIncluded?: boolean }
	onStart: (choice: InvoiceStartChoice) => void
	onBack: () => void
}

type StartField = "customer" | "vehicle" | "vat"

const VAT_CHOICES = [
	{ included: true, title: "VAT included", text: "Each item has its own VAT rate, 5% by default. An item set to 0% shows “Not included”." },
	{ included: false, title: "VAT not included", text: "The invoice is created with VAT 0%." },
]

export function InvoiceStart({ customers, initial, onStart, onBack }: Props) {
	const mayAddCustomer = usePermission(PERMISSIONS.customerCreate)
	const mayAddVehicle = usePermission(PERMISSIONS.customerEdit)
	const [customerId, setCustomerId] = useState(initial?.customerId ? String(initial.customerId) : "")
	const [vehicleId, setVehicleId] = useState(initial?.vehicleId ? String(initial.vehicleId) : "")
	const [vatIncluded, setVatIncluded] = useState<boolean | null>(initial?.vatIncluded ?? null)
	const [errors, setErrors] = useState<Partial<Record<StartField, string>>>({})
	const [addingVehicle, setAddingVehicle] = useState(false)
	const customer = customers.find((item) => String(item.id) === customerId)
	const query = useVehicles(customer?.id ?? 0)
	const vehicles = customer ? (query.data ?? []) : []
	const vehicle = vehicles.find((item) => String(item.id) === vehicleId)
	const noVehicles = Boolean(customer) && query.data !== undefined && vehicles.length === 0

	const next = () => {
		const found: Partial<Record<StartField, string>> = {}
		if (!customer) found.customer = "Please select a customer"
		else if (!vehicle) found.vehicle = noVehicles ? "This customer has no vehicles. Add a vehicle first" : "Please select a vehicle"
		if (customer && vehicle && vatIncluded === null) found.vat = "Please choose whether VAT is included"
		setErrors(found)
		if (customer && vehicle && vatIncluded !== null) onStart({ customer, vehicle, vatIncluded })
	}

	return (
		<FormPage title="New invoice" onBack={onBack} footer={<Button label="Continue" onPress={next} style={{ flex: 1 }} />}>
			<SelectField
				label="Customer"
				searchable
				placeholder="Choose a company or contact"
				empty="No customers found"
				error={errors.customer}
				value={customerId}
				options={customers.map((item) => ({ value: String(item.id), label: customerLabel(item), keywords: `${item.name} ${item.company} ${item.phone}` }))}
				onChange={(value) => {
					if (value !== customerId) setVehicleId("")
					setCustomerId(value)
					setErrors({})
				}}
			/>
			{!customer && mayAddCustomer ? <Button small kind="plain" icon="plus" label="Add a new customer" onPress={() => router.push("/customers/new?then=invoice")} style={{ alignSelf: "flex-start", marginTop: -8 }} /> : null}
			{customer && query.isPending ? <Txt v="muted">Loading vehicles…</Txt> : null}
			{customer && query.isError && !query.data ? (
				<Notice tone="danger" text={getErrorMessage(query.error)}>
					<Button small kind="outline" label="Try again" onPress={() => void query.refetch()} />
				</Notice>
			) : null}
			{noVehicles ? (
				<Notice tone="neutral" icon="truck" text={errors.vehicle ?? "This customer has no vehicles yet. Add a vehicle first."}>
					{mayAddVehicle ? <Button small kind="outline" icon="plus" label="Add a vehicle" onPress={() => setAddingVehicle(true)} /> : null}
				</Notice>
			) : null}
			{vehicles.length > 0 ? (
				<SelectField
					label="Vehicle"
					placeholder="Choose a plate number"
					empty="No vehicles found"
					error={errors.vehicle}
					value={vehicleId}
					options={vehicles.map((item) => ({ value: String(item.id), label: item.vehicle_number, note: [item.vehicle_type, item.model].filter(Boolean).join(" · ") }))}
					onChange={(value) => {
						setVehicleId(value)
						setErrors((current) => ({ ...current, vehicle: undefined }))
					}}
				/>
			) : null}
			{vehicle ? (
				<Field label="Is VAT included in this invoice?" error={errors.vat}>
					<View style={{ gap: 10 }} accessibilityRole="radiogroup">
						{VAT_CHOICES.map((choice) => {
							const active = vatIncluded === choice.included
							return (
								<Pressable
									key={choice.title}
									accessibilityRole="radio"
									accessibilityState={{ checked: active }}
									onPress={() => {
										setVatIncluded(choice.included)
										setErrors((current) => ({ ...current, vat: undefined }))
									}}
									style={[styles.choice, active && styles.choiceActive]}
								>
									<View style={{ flex: 1 }}>
										<Txt v="strong" color={active ? colors.accent : colors.ink} style={{ fontSize: 15 }}>
											{choice.title}
										</Txt>
										<Txt v="caption" style={{ marginTop: 4 }}>
											{choice.text}
										</Txt>
									</View>
									{active ? <Icon name="check" color={colors.accent} /> : null}
								</Pressable>
							)
						})}
					</View>
				</Field>
			) : null}
			{addingVehicle && customer ? (
				<VehicleSheet
					customerId={customer.id}
					onClose={() => setAddingVehicle(false)}
					onSaved={(saved) => {
						if (saved?.[0]) setVehicleId(String(saved[0].id))
						setErrors({})
					}}
				/>
			) : null}
		</FormPage>
	)
}

const styles = StyleSheet.create({
	choice: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderColor: colors.inputLine, borderRadius: 16, backgroundColor: colors.card, padding: 16 },
	choiceActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
})
