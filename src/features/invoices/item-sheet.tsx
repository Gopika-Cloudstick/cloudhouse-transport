import { useState } from "react"
import { View } from "react-native"

import { hasExtraDecimals, lineValues } from "@/core/rules/invoice-rules"
import type { LineState } from "@/core/rules/invoice-rules"
import { confirmAction } from "@/core/utils/confirm"
import { formatMoney, withCurrency } from "@/core/utils/format"
import { lineTaxable, lineVat, round2 } from "@/core/utils/invoice-calc"
import { ALLOWED_VAT_PERCENTS } from "@/core/utils/invoice-vat"
import { collectErrors } from "@/core/utils/validation"
import type { FormErrors } from "@/core/utils/validation"
import { colors } from "@/theme/theme"
import { Button, Segmented } from "@/ui/controls"
import { Field, NumberField, TextField } from "@/ui/fields"
import { DetailRow } from "@/ui/layout"
import { Sheet } from "@/ui/sheet"

interface Props {
	line: LineState
	isNew: boolean
	vatIncluded: boolean
	onSave: (line: LineState) => void
	onRemove: () => void
	onClose: () => void
}

type ItemField = "description" | "quantity" | "unit_price" | "discount_percent"

const DECIMALS = "At most 2 decimal places"
const VAT_OPTIONS = ALLOWED_VAT_PERCENTS.map((rate) => ({ value: String(rate), label: `${rate}%` }))

function checkItem(line: LineState): FormErrors<ItemField> {
	const price = line.unit_price.trim()
	const discount = Number(line.discount_percent)
	return collectErrors<ItemField>({
		description: line.description.trim() === "" ? "Description is required" : "",
		quantity: !(Number(line.quantity) > 0) ? "Enter a quantity above 0" : hasExtraDecimals(line.quantity) ? DECIMALS : "",
		unit_price: price === "" || Number.isNaN(Number(price)) ? "Enter a unit price" : hasExtraDecimals(price) ? DECIMALS : "",
		discount_percent: Number.isNaN(discount) || discount < 0 || discount > 100 ? "Between 0 and 100" : hasExtraDecimals(line.discount_percent) ? DECIMALS : "",
	})
}

export function ItemSheet({ line: initial, isNew, vatIncluded, onSave, onRemove, onClose }: Props) {
	const [line, setLine] = useState(initial)
	const [errors, setErrors] = useState<FormErrors<ItemField>>({})
	const change = (patch: Partial<LineState>) => {
		setLine({ ...line, ...patch })
		setErrors((current) => ({ ...current, ...Object.fromEntries(Object.keys(patch).map((key) => [key, undefined])) }))
	}
	const values = lineValues(line, vatIncluded)
	const taxable = lineTaxable(values)
	const vat = lineVat(taxable, values.tax_percent)

	const save = () => {
		const found = checkItem(line)
		setErrors(found)
		if (Object.keys(found).length > 0) return
		onSave({ ...line, description: line.description.trim(), discount_percent: line.discount_percent.trim() || "0" })
		onClose()
	}

	const close = async () => {
		const changed = JSON.stringify(line) !== JSON.stringify(initial)
		if (changed && !(await confirmAction({ title: "Discard changes?", message: "The changes to this item have not been saved.", confirmLabel: "Discard", cancelLabel: "Keep editing", danger: true }))) return
		onClose()
	}

	return (
		<Sheet
			title={isNew ? "Add item" : "Edit item"}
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
					<Button label={isNew ? "Add item" : "Save item"} onPress={save} style={{ flex: 1 }} />
				</View>
			}
		>
			<TextField label="Description" multiline autoFocus={isNew} value={line.description} onChangeText={(description) => change({ description })} error={errors.description} />
			<View style={{ flexDirection: "row", gap: 12 }}>
				<View style={{ flex: 1 }}>
					<NumberField label="Quantity" value={line.quantity} onChangeText={(quantity) => change({ quantity })} error={errors.quantity} selectTextOnFocus />
				</View>
				<View style={{ flex: 1.4 }}>
					<NumberField label={withCurrency("Unit price")} signed placeholder="0.00" value={line.unit_price} onChangeText={(unit_price) => change({ unit_price })} error={errors.unit_price} />
				</View>
			</View>
			<View style={{ flexDirection: "row", gap: 12 }}>
				<View style={{ flex: 1 }}>
					<NumberField label="Discount %" value={line.discount_percent} onChangeText={(discount_percent) => change({ discount_percent })} error={errors.discount_percent} selectTextOnFocus />
				</View>
				<View style={{ flex: 1.4 }}>
					{vatIncluded ? (
						<Field label="VAT rate">
							<Segmented label="VAT rate" options={VAT_OPTIONS} value={line.tax_percent} onChange={(tax_percent) => change({ tax_percent })} />
						</Field>
					) : null}
				</View>
			</View>
			<View style={{ backgroundColor: colors.ground, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 6 }}>
				<DetailRow label="Taxable value" value={formatMoney(taxable)} />
				<DetailRow label="VAT amount" value={vatIncluded && values.tax_percent === 0 ? "Not included" : formatMoney(vat)} />
				<DetailRow label="Gross amount" value={formatMoney(round2(taxable + vat))} strong />
			</View>
		</Sheet>
	)
}
