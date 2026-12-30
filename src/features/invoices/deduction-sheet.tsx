import { useState } from "react"
import { View } from "react-native"

import { hasExtraDecimals } from "@/core/rules/invoice-rules"
import type { DeductionState } from "@/core/rules/invoice-rules"
import { confirmAction } from "@/core/utils/confirm"
import { withCurrency } from "@/core/utils/format"
import { collectErrors } from "@/core/utils/validation"
import type { FormErrors } from "@/core/utils/validation"
import { Button } from "@/ui/controls"
import { NumberField, TextField } from "@/ui/fields"
import { Sheet } from "@/ui/sheet"

interface Props {
	deduction: DeductionState
	isNew: boolean
	onSave: (deduction: DeductionState) => void
	onRemove: () => void
	onClose: () => void
}

type DeductionField = "description" | "amount"

function checkDeduction(deduction: DeductionState): FormErrors<DeductionField> {
	return collectErrors<DeductionField>({
		description: deduction.description.trim() === "" ? "Description is required" : "",
		amount: !(Number(deduction.amount) > 0) ? "Enter an amount above 0" : hasExtraDecimals(deduction.amount) ? "At most 2 decimal places" : "",
	})
}

export function DeductionSheet({ deduction: initial, isNew, onSave, onRemove, onClose }: Props) {
	const [deduction, setDeduction] = useState(initial)
	const [errors, setErrors] = useState<FormErrors<DeductionField>>({})
	const change = (patch: Partial<DeductionState>) => {
		setDeduction({ ...deduction, ...patch })
		setErrors((current) => ({ ...current, ...Object.fromEntries(Object.keys(patch).map((key) => [key, undefined])) }))
	}

	const save = () => {
		const found = checkDeduction(deduction)
		setErrors(found)
		if (Object.keys(found).length > 0) return
		onSave({ ...deduction, description: deduction.description.trim() })
		onClose()
	}

	const close = async () => {
		const changed = JSON.stringify(deduction) !== JSON.stringify(initial)
		if (changed && !(await confirmAction({ title: "Discard changes?", message: "The changes to this deduction have not been saved.", confirmLabel: "Discard", cancelLabel: "Keep editing", danger: true }))) return
		onClose()
	}

	return (
		<Sheet
			title={isNew ? "Add deduction" : "Edit deduction"}
			onClose={() => void close()}
			footer={
				<View style={{ flexDirection: "row", gap: 10 }}>
					{isNew ? null : (
						<Button
							kind="dangerOutline"
							icon="trash"
							label="Remove"
							onPress={() => {
								onClose()
								onRemove()
							}}
						/>
					)}
					<Button label={isNew ? "Add deduction" : "Save deduction"} onPress={save} style={{ flex: 1 }} />
				</View>
			}
		>
			<TextField label="Description" maxLength={200} autoFocus={isNew} placeholder="e.g. Advance recovered" value={deduction.description} onChangeText={(description) => change({ description })} error={errors.description} />
			<NumberField label={withCurrency("Amount")} placeholder="0.00" value={deduction.amount} onChangeText={(amount) => change({ amount })} error={errors.amount} />
		</Sheet>
	)
}
