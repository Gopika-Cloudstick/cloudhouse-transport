import type { VehiclePayload } from "@/core/types/vehicle-types"

export const EMPTY_VEHICLE_ROW: VehiclePayload = { vehicle_number: "", vehicle_type: "", model: "" }

export interface VehicleRowCheck {
	/** Messages keyed by the row's position in the list that was checked. */
	errors: Record<number, string>
	/** Trimmed rows ready to send; fully blank rows are left out. */
	rows: VehiclePayload[]
}

/** Every row needs a vehicle number and no number may repeat. Fully blank rows are ignored. */
export function checkVehicleRows(rows: VehiclePayload[]): VehicleRowCheck {
	const errors: Record<number, string> = {}
	const seen = new Set<string>()
	const cleaned: VehiclePayload[] = []
	rows.forEach((row, index) => {
		const number = row.vehicle_number.trim()
		const type = row.vehicle_type.trim()
		const model = row.model.trim()
		if (number === "" && type === "" && model === "") return
		const key = number.toUpperCase()
		if (number === "") errors[index] = "Vehicle number is required"
		else if (seen.has(key)) errors[index] = DUPLICATE_ROW_MESSAGE
		seen.add(key)
		cleaned.push({ vehicle_number: number, vehicle_type: type, model })
	})
	return { errors, rows: cleaned }
}

export const DUPLICATE_ROW_MESSAGE = "This vehicle number is entered more than once"

/** A vehicle number the server says is already registered, with the reason to show. */
export interface VehicleConflict {
	vehicle_number: string
	message: string
}

const numberKey = (row: VehiclePayload) => row.vehicle_number.trim().toUpperCase()

/** Puts each server conflict on the row(s) that typed that number. Keys are positions in `rows`. */
export function conflictErrors(rows: VehiclePayload[], conflicts: VehicleConflict[]): Record<number, string> {
	const byNumber = new Map(conflicts.map((conflict) => [conflict.vehicle_number.trim().toUpperCase(), conflict.message]))
	const errors: Record<number, string> = {}
	rows.forEach((row, index) => {
		const message = byNumber.get(numberKey(row))
		if (message) errors[index] = message
	})
	return errors
}

/** A "entered more than once" message only stays while an earlier row still has the same number. */
export function pruneDuplicateErrors(errors: Record<number, string>, rows: VehiclePayload[]): Record<number, string> {
	const next: Record<number, string> = {}
	for (const [key, message] of Object.entries(errors)) {
		const index = Number(key)
		const row = rows[index]
		if (!row || !message) continue
		if (message === DUPLICATE_ROW_MESSAGE && !rows.slice(0, index).some((other) => numberKey(other) !== "" && numberKey(other) === numberKey(row))) continue
		next[index] = message
	}
	return next
}

/** After row `removed` is deleted: its message goes, and the messages of the rows below move up with their rows. */
export function shiftErrorsAfterRemove(errors: Record<number, string>, removed: number): Record<number, string> {
	const next: Record<number, string> = {}
	for (const [key, message] of Object.entries(errors)) {
		const index = Number(key)
		if (index === removed || !message) continue
		next[index > removed ? index - 1 : index] = message
	}
	return next
}
