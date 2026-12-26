import { locale } from "@/core/locale"
import { useState } from "react"
import { View } from "react-native"

import { customerService } from "@/core/services/customerService"
import { vehicleService } from "@/core/services/vehicleService"
import type { Customer, CustomerPayload } from "@/core/types/customer-types"
import type { VehiclePayload } from "@/core/types/vehicle-types"
import { getErrorMessage } from "@/core/utils/error"
import { customerLabel } from "@/core/utils/format"
import { showToast } from "@/core/utils/toast"
import { collectErrors, emailError, phoneError, requiredError } from "@/core/utils/validation"
import type { FormErrors } from "@/core/utils/validation"
import { checkVehicleRows, conflictErrors } from "@/core/utils/vehicle"
import { refreshAfter } from "@/hooks/query-client"
import { leave, useLeaveGuard, useSave } from "@/hooks/use-form-save"
import { useUserId } from "@/hooks/use-session"
import { Button, Segmented, SwitchRow } from "@/ui/controls"
import { Field, PhoneField, TextField } from "@/ui/fields"
import { FormPage } from "@/ui/layout"
import { Txt } from "@/ui/text"
import { toPayload } from "./customer-actions"
import { VehicleRows } from "./vehicle-rows"

type CustomerField = "name" | "phone" | "email" | "country"
type CountryChoice = "UAE" | "Other"

const COUNTRIES = [
	{ value: "UAE", label: "UAE" },
	{ value: "Other", label: "Other" },
] as const

const EMPTY_FORM: CustomerPayload = { name: "", company: "", phone: "", email: "", address: "", country: "UAE", tax_id: "", default_currency: "", notes: "", is_active: true }

/** A saved country other than UAE means "Other" was chosen; a literal "Other" carries no real name. */
function initialCountry(country: string): { choice: CountryChoice; other: string } {
	if (country.trim() === "" || country === "UAE") return { choice: "UAE", other: "" }
	return { choice: "Other", other: country === "Other" ? "" : country }
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

interface Props {
	customer?: Customer
	/** Where to go after adding; left out to go back. */
	onAdded?: (customer: Customer) => void
}

export function CustomerForm({ customer, onAdded }: Props) {
	const userId = useUserId()
	const [initial] = useState(() => {
		const form = customer ? toPayload(customer) : EMPTY_FORM
		return { form, country: initialCountry(form.country ?? ""), vehicles: [] as VehiclePayload[] }
	})
	const [form, setForm] = useState(initial.form)
	const [country, setCountry] = useState(initial.country)
	const [vehicles, setVehicles] = useState(initial.vehicles)
	const [errors, setErrors] = useState<FormErrors<CustomerField>>({})
	const [vehicleErrors, setVehicleErrors] = useState<Record<number, string>>({})
	const [checking, setChecking] = useState(false)
	const { saving, error, unconfirmed, save, reset, setError } = useSave()

	const dirty = JSON.stringify({ form, country, vehicles }) !== JSON.stringify(initial)
	const guard = useLeaveGuard({ dirty, saving: saving || checking })
	const locked = saving || unconfirmed
	const invalid = Object.values(errors).some(Boolean) || Object.keys(vehicleErrors).length > 0

	const setField = <K extends keyof CustomerPayload>(key: K, value: CustomerPayload[K]) => {
		setForm((current) => ({ ...current, [key]: value }))
		setErrors((current) => ({ ...current, [key]: undefined }))
	}

	const done = (saved?: Customer) => {
		showToast(`Customer ${customerLabel(form)} ${customer ? "updated" : "added"}`)
		void refreshAfter("customers")
		guard.finish(() => (saved?.id && onAdded ? onAdded(saved) : leave()))
	}

	const submit = async () => {
		const found = collectErrors<CustomerField>({
			name: requiredError(form.name, "Contact name"),
			phone: phoneError(form.phone, true),
			email: emailError(form.email),
			country: country.choice === "Other" ? requiredError(country.other, "Country name") : "",
		})
		const check = checkVehicleRows(vehicles)
		setErrors(found)
		setVehicleErrors(check.errors)
		if (Object.keys(found).length > 0 || Object.keys(check.errors).length > 0) return
		const payload: CustomerPayload = { ...form, country: country.choice === "Other" ? country.other.trim() : "UAE", default_currency: locale().currency }
		let saved: Customer | undefined
		let clashed = false
		const ok = await save(async () => {
			if (customer) {
				await customerService.update(userId, customer.id, payload)
				return
			}
			if (check.rows.length > 0) {
				// a vehicle number belongs to one customer across the whole application: ask the server before saving.
				// When the check cannot run, the server still rejects a taken number.
				const conflicts = await vehicleService.check(userId, { numbers: check.rows.map((row) => row.vehicle_number) }).catch(() => [])
				const clashes = conflictErrors(vehicles, conflicts ?? [])
				if (Object.keys(clashes).length > 0) {
					clashed = true
					setVehicleErrors(clashes)
					return
				}
			}
			saved = await customerService.create(userId, { ...payload, vehicles: check.rows })
		}, !customer)
		if (ok && !clashed) done(saved)
	}

	/** After a lost reply: was the customer added after all? */
	const checkSaved = async () => {
		setChecking(true)
		try {
			const list = (await customerService.list(userId, { page: 1, limit: 50, search: form.phone })).data ?? []
			const match = list.filter((item) => item.phone === form.phone && same(item.name, form.name) && same(item.company ?? "", form.company)).sort((a, b) => b.id - a.id)[0]
			if (match) return done(match)
			reset()
			showToast("It was not saved. You can save again", "error")
		} catch (problem) {
			setError(getErrorMessage(problem))
		} finally {
			setChecking(false)
		}
	}

	return (
		<FormPage
			title={customer ? "Edit customer" : "Add customer"}
			onBack={leave}
			footer={
				<View style={{ flex: 1, gap: 10 }}>
					{error || invalid ? <Txt v="error">{error || "Please check the highlighted fields"}</Txt> : null}
					{unconfirmed ? (
						<Button label="Check" icon="refresh" busy={checking} onPress={() => void checkSaved()} />
					) : (
						<Button label={saving ? "Saving…" : customer ? "Save changes" : "Save customer"} busy={saving} onPress={() => void submit()} />
					)}
				</View>
			}
		>
			<TextField label="Contact name *" autoCapitalize="words" editable={!locked} value={form.name} error={errors.name} onChangeText={(value) => setField("name", value)} />
			<TextField label="Company" autoCapitalize="words" editable={!locked} value={form.company} onChangeText={(value) => setField("company", value)} />
			<PhoneField label="Phone *" editable={!locked} value={form.phone} error={errors.phone} onChangeText={(value) => setField("phone", value)} />
			<TextField label="Email" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} editable={!locked} value={form.email} error={errors.email} onChangeText={(value) => setField("email", value)} />
			<Field label="Country">
				<Segmented
					label="Country"
					options={COUNTRIES}
					value={country.choice}
					disabled={locked}
					onChange={(choice) => {
						setCountry({ ...country, choice })
						setErrors((current) => ({ ...current, country: undefined }))
					}}
				/>
			</Field>
			{country.choice === "Other" ? (
				<TextField
					label="Country name *"
					placeholder="Enter the country"
					maxLength={60}
					autoCapitalize="words"
					editable={!locked}
					value={country.other}
					error={errors.country}
					onChangeText={(other) => {
						setCountry({ ...country, other })
						setErrors((current) => ({ ...current, country: undefined }))
					}}
				/>
			) : null}
			<TextField label="TRN" autoCorrect={false} editable={!locked} value={form.tax_id} onChangeText={(value) => setField("tax_id", value)} />
			<TextField label="Address" editable={!locked} value={form.address} onChangeText={(value) => setField("address", value)} />
			<TextField label="Notes" multiline editable={!locked} value={form.notes} onChangeText={(value) => setField("notes", value)} />
			{customer ? null : (
				<Field label="Vehicles" optional>
					<VehicleRows rows={vehicles} errors={vehicleErrors} minRows={0} disabled={locked} onChange={setVehicles} onErrorsChange={setVehicleErrors} />
				</Field>
			)}
			<SwitchRow label="Active customer" value={form.is_active} disabled={locked} onChange={(value) => setField("is_active", value)} />
		</FormPage>
	)
}
