import { StyleSheet, View } from "react-native"

import type { VehiclePayload } from "@/core/types/vehicle-types"
import { EMPTY_VEHICLE_ROW, pruneDuplicateErrors, shiftErrorsAfterRemove } from "@/core/utils/vehicle"
import { colors } from "@/theme/theme"
import { Button, IconButton, Row } from "@/ui/controls"
import { TextField } from "@/ui/fields"
import { Txt } from "@/ui/text"

interface Props {
	rows: VehiclePayload[]
	/** Messages keyed by the row's position. */
	errors: Record<number, string>
	/** Fewest rows the list may be reduced to. */
	minRows: number
	/** Hides the add and remove controls, for editing one saved vehicle. */
	fixed?: boolean
	disabled?: boolean
	onChange: (rows: VehiclePayload[]) => void
	onErrorsChange: (errors: Record<number, string>) => void
}

export function VehicleRows({ rows, errors, minRows, fixed = false, disabled = false, onChange, onErrorsChange }: Props) {
	// typing in a row clears its message, and "entered more than once" goes as soon as the clash is gone
	const setRow = (index: number, key: keyof VehiclePayload, value: string) => {
		const next = rows.map((row, position) => (position === index ? { ...row, [key]: value } : row))
		onChange(next)
		const { [index]: _cleared, ...rest } = errors
		onErrorsChange(pruneDuplicateErrors(rest, next))
	}

	// removing a row removes its message too; the rows below move up and keep their own messages
	const removeRow = (index: number) => {
		const next = rows.filter((_, position) => position !== index)
		onChange(next)
		onErrorsChange(pruneDuplicateErrors(shiftErrorsAfterRemove(errors, index), next))
	}

	return (
		<View style={{ gap: 12 }}>
			{rows.map((row, index) => (
				<View key={index} style={fixed ? { gap: 14 } : styles.box}>
					{fixed ? null : (
						<Row>
							<Txt v="label">{`Vehicle ${index + 1}`}</Txt>
							<IconButton kind="plain" icon="trash" color={colors.danger} label={`Remove vehicle ${index + 1}`} disabled={disabled || rows.length <= minRows} onPress={() => removeRow(index)} />
						</Row>
					)}
					<TextField label="Vehicle number *" placeholder="e.g. DXB A 12345" maxLength={30} autoCapitalize="characters" autoCorrect={false} editable={!disabled} value={row.vehicle_number} error={errors[index]} onChangeText={(value) => setRow(index, "vehicle_number", value)} />
					<TextField label="Type" placeholder="e.g. Truck" maxLength={50} editable={!disabled} value={row.vehicle_type} onChangeText={(value) => setRow(index, "vehicle_type", value)} />
					<TextField label="Model" placeholder="e.g. Volvo FH16" maxLength={100} editable={!disabled} value={row.model} onChangeText={(value) => setRow(index, "model", value)} />
				</View>
			))}
			{fixed ? null : <Button small kind="soft" icon="plus" label={rows.length === 0 ? "Add a vehicle" : "Add another vehicle"} disabled={disabled} onPress={() => onChange([...rows, EMPTY_VEHICLE_ROW])} />}
		</View>
	)
}

const styles = StyleSheet.create({
	box: { borderWidth: 1, borderColor: colors.line, borderRadius: 16, backgroundColor: colors.card, paddingHorizontal: 14, paddingTop: 4, paddingBottom: 14, gap: 12 },
})
