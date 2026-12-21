import { useState } from "react"
import { View } from "react-native"

import { PERMISSIONS } from "@/core/permissions"
import { bankService } from "@/core/services/bankService"
import { confirmAction } from "@/core/utils/confirm"
import { getErrorMessage } from "@/core/utils/error"
import { showToast } from "@/core/utils/toast"
import { useBanks } from "@/hooks/queries"
import { refreshAfter } from "@/hooks/query-client"
import { usePermission, useUserId } from "@/hooks/use-session"
import { Button, Row } from "@/ui/controls"
import { SelectField, TextField } from "@/ui/fields"
import { Sheet } from "@/ui/sheet"

const MAX_NAME = 100

interface BankFieldProps {
	/** Selected bank name; an empty string means no bank (the field is optional). */
	value: string
	onChange: (name: string) => void
	disabled?: boolean
}

/** Optional bank picker: choose a saved bank, add a new one, or delete the selected one from the list. */
export function BankField({ value, onChange, disabled = false }: BankFieldProps) {
	const userId = useUserId()
	const canManage = usePermission(PERMISSIONS.bankManage)
	const query = useBanks()
	const banks = query.data ?? []
	const [adding, setAdding] = useState(false)
	const [name, setName] = useState("")
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState("")
	const selected = banks.find((bank) => bank.name === value)

	const startAdd = () => {
		setName("")
		setError("")
		setAdding(true)
	}

	const add = async () => {
		const clean = name.trim().replace(/\s+/g, " ")
		if (clean === "") return setError("Enter the bank name")
		if (clean.length > MAX_NAME) return setError(`Bank name can be up to ${MAX_NAME} characters`)
		const existing = banks.find((bank) => bank.name.toLowerCase() === clean.toLowerCase())
		if (existing) {
			onChange(existing.name)
			return setAdding(false)
		}
		setBusy(true)
		setError("")
		try {
			const bank = await bankService.create(userId, clean)
			onChange(bank.name)
			setAdding(false)
			showToast(`Bank ${bank.name} added`)
			void refreshAfter("banks")
		} catch (problem) {
			setError(getErrorMessage(problem))
		}
		setBusy(false)
	}

	const remove = async () => {
		if (!selected) return
		const message = `Delete "${selected.name}" from the bank list? Payments and expenses already recorded with this bank keep their bank name.`
		if (!(await confirmAction({ title: "Delete bank", message, confirmLabel: "Delete", danger: true }))) return
		setBusy(true)
		try {
			await bankService.remove(userId, selected.id)
			onChange("")
			showToast(`Bank ${selected.name} deleted`)
			void refreshAfter("banks")
		} catch (problem) {
			showToast(getErrorMessage(problem), "error")
		}
		setBusy(false)
	}

	const options = [{ value: "", label: query.isPending ? "Loading banks…" : "No bank selected" }, ...banks.map((bank) => ({ value: bank.name, label: bank.name }))]
	// a saved record keeps its bank after the bank was deleted from the list
	if (value !== "" && !selected) options.push({ value, label: value })

	return (
		<View style={{ gap: 8 }}>
			<SelectField label="Bank" optional value={value} options={options} onChange={onChange} disabled={disabled || busy} error={query.isError && !query.data ? getErrorMessage(query.error) : undefined} />
			{canManage ? (
				<Row style={{ justifyContent: "flex-start", gap: 8 }}>
					<Button small kind="soft" icon="plus" label="Add bank" accessibilityLabel="Add a new bank" disabled={disabled || busy || query.isPending} onPress={startAdd} />
					{selected ? <Button small kind="dangerOutline" icon="trash" label="Delete bank" accessibilityLabel={`Delete ${selected.name}`} disabled={disabled || busy} onPress={() => void remove()} /> : null}
				</Row>
			) : null}
			{adding ? (
				<Sheet title="Add a new bank" onClose={() => setAdding(false)} locked={busy} footer={<Button label={busy ? "Adding…" : "Add"} busy={busy} onPress={() => void add()} />}>
					<TextField
						label="Bank name"
						placeholder="New bank name"
						autoFocus
						maxLength={MAX_NAME}
						value={name}
						editable={!busy}
						error={error}
						onSubmitEditing={() => void add()}
						onChangeText={(text) => {
							setName(text)
							setError("")
						}}
					/>
				</Sheet>
			) : null}
		</View>
	)
}
