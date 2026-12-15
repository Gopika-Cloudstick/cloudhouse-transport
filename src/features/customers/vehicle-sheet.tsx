import { useState } from "react"

import { vehicleService } from "@/core/services/vehicleService"
import type { Vehicle, VehiclePayload } from "@/core/types/vehicle-types"
import { confirmAction } from "@/core/utils/confirm"
import { getErrorMessage } from "@/core/utils/error"
import { showToast } from "@/core/utils/toast"
import { checkVehicleRows, conflictErrors, EMPTY_VEHICLE_ROW } from "@/core/utils/vehicle"
import { refreshAfter } from "@/hooks/query-client"
import { useSave } from "@/hooks/use-form-save"
import { useUserId } from "@/hooks/use-session"
import { Button } from "@/ui/controls"
import { Notice } from "@/ui/layout"
import { Sheet } from "@/ui/sheet"
import { VehicleRows } from "./vehicle-rows"

interface Props {
	customerId: number
	/** The vehicle to edit; left out to add one or more. */
	vehicle?: Vehicle
	onClose: () => void
	/** Called with the saved vehicles, just before `onClose`. */
	onSaved?: (vehicles: Vehicle[]) => void
}

const numberKey = (row: { vehicle_number: string }) => row.vehicle_number.trim().toUpperCase()

export function VehicleSheet({ customerId, vehicle, onClose, onSaved }: Props) {
	const userId = useUserId()
	const [initial] = useState<VehiclePayload[]>([vehicle ? { vehicle_number: vehicle.vehicle_number, vehicle_type: vehicle.vehicle_type, model: vehicle.model } : EMPTY_VEHICLE_ROW])
	const [rows, setRows] = useState(initial)
	const [rowErrors, setRowErrors] = useState<Record<number, string>>({})
	const [checking, setChecking] = useState(false)
	const { saving, error, unconfirmed, save, reset, setError } = useSave()

	const close = async () => {
		const dirty = JSON.stringify(rows) !== JSON.stringify(initial)
		if (dirty && !(await confirmAction({ title: "Discard changes?", message: "What you typed here has not been saved.", confirmLabel: "Discard", cancelLabel: "Keep editing", danger: true }))) return
		onClose()
	}

	const done = (vehicles: Vehicle[]) => {
		const [first] = vehicles
		showToast(vehicle ? `Vehicle ${first.vehicle_number} updated` : vehicles.length > 1 ? `${vehicles.length} vehicles added` : `Vehicle ${first.vehicle_number} added`)
		void refreshAfter("customers")
		onSaved?.(vehicles)
		onClose()
	}

	const submit = async () => {
		const check = checkVehicleRows(rows)
		setRowErrors(check.errors)
		if (Object.keys(check.errors).length > 0) return
		if (check.rows.length === 0) return setRowErrors({ 0: "Vehicle number is required" })
		let saved: Vehicle[] = []
		await save(async () => {
			// a vehicle number belongs to one customer across the whole application: ask the server before saving.
			// When the check cannot run, the server still rejects a taken number.
			const conflicts = await vehicleService.check(userId, { numbers: check.rows.map((row) => row.vehicle_number), customer_id: customerId, exclude_vehicle_id: vehicle?.id }).catch(() => [])
			const clashes = conflictErrors(rows, conflicts ?? [])
			if (Object.keys(clashes).length > 0) return setRowErrors(clashes)
			saved = vehicle ? [await vehicleService.update(userId, customerId, vehicle.id, check.rows[0])] : await vehicleService.create(userId, customerId, check.rows)
		}, !vehicle)
		if (saved.length > 0) done(saved)
	}

	/** After a lost reply: were the vehicles added after all? */
	const checkSaved = async () => {
		setChecking(true)
		try {
			const wanted = new Set(checkVehicleRows(rows).rows.map(numberKey))
			const found = ((await vehicleService.list(userId, customerId, { page: 0, limit: 0 })).data ?? []).filter((item) => wanted.has(numberKey(item)))
			if (found.length > 0 && found.length === wanted.size) return done(found)
			reset()
			showToast("It was not saved. You can save again", "error")
		} catch (problem) {
			setError(getErrorMessage(problem))
		} finally {
			setChecking(false)
		}
	}

	return (
		<Sheet title={vehicle ? "Edit vehicle" : "Add vehicles"} onClose={() => void close()} locked={saving || checking}>
			<VehicleRows rows={rows} errors={rowErrors} minRows={1} fixed={Boolean(vehicle)} disabled={saving || unconfirmed} onChange={setRows} onErrorsChange={setRowErrors} />
			{error ? <Notice tone="danger" text={error} /> : null}
			{unconfirmed ? (
				<Button label="Check" icon="refresh" busy={checking} onPress={() => void checkSaved()} />
			) : (
				<Button label={saving ? "Saving…" : vehicle ? "Save changes" : rows.length > 1 ? `Save ${rows.length} vehicles` : "Save vehicle"} busy={saving} onPress={() => void submit()} />
			)}
		</Sheet>
	)
}
