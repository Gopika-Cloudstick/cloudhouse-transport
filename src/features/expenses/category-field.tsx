import { useState } from "react"
import { View } from "react-native"

import { PERMISSIONS } from "@/core/permissions"
import { cleanText } from "@/core/rules/expense-rules"
import { expenseCategoryService } from "@/core/services/expenseCategoryService"
import { getErrorMessage } from "@/core/utils/error"
import { showToast } from "@/core/utils/toast"
import { useCategories } from "@/hooks/queries"
import { refreshAfter } from "@/hooks/query-client"
import { usePermission, useUserId } from "@/hooks/use-session"
import { Button } from "@/ui/controls"
import { SelectField, TextField } from "@/ui/fields"
import { Sheet } from "@/ui/sheet"

export const MAX_CATEGORY_NAME = 60

interface Props {
	/** Selected category id; "" when none is chosen yet. */
	value: string
	/** The category the expense was saved with stays selectable even after it was switched off. */
	saved?: { id: string; name: string }
	error?: string
	disabled?: boolean
	onChange: (id: string) => void
}

/** Required category picker; a new category can be added on the spot. */
export function CategoryField({ value, saved, error, disabled, onChange }: Props) {
	const userId = useUserId()
	const canManage = usePermission(PERMISSIONS.expenseCategoryManage)
	const query = useCategories()
	const categories = query.data ?? []
	const [adding, setAdding] = useState(false)
	const [name, setName] = useState("")
	const [busy, setBusy] = useState(false)
	const [addError, setAddError] = useState("")
	// just added: shown until the list has been loaded again
	const [added, setAdded] = useState<{ id: string; name: string } | null>(null)
	const selectable = categories.filter((category) => category.is_active || String(category.id) === saved?.id)

	const add = async () => {
		if (busy) return
		const clean = cleanText(name)
		if (clean === "") return setAddError("Enter a category name")
		const existing = categories.find((category) => category.name.toLowerCase() === clean.toLowerCase())
		if (existing && !selectable.includes(existing)) return setAddError("This category exists but is inactive. Activate it under Manage categories on the Expenses page")
		if (existing) {
			onChange(String(existing.id))
			return setAdding(false)
		}
		setBusy(true)
		setAddError("")
		try {
			const category = await expenseCategoryService.create(userId, clean)
			setAdded({ id: String(category.id), name: category.name })
			onChange(String(category.id))
			setAdding(false)
			showToast(`Category ${category.name} added`)
			void refreshAfter("categories")
		} catch (problem) {
			setAddError(getErrorMessage(problem))
		}
		setBusy(false)
	}

	const options = selectable.map((category) => ({ value: String(category.id), label: category.is_active ? category.name : `${category.name} (inactive)` }))
	for (const extra of [added, saved]) if (extra && !options.some((option) => option.value === extra.id)) options.push({ value: extra.id, label: extra.name })

	return (
		<View style={{ gap: 8 }}>
			<SelectField
				label="Category *"
				value={value}
				options={options}
				placeholder={query.isPending ? "Loading categories…" : "Choose a category"}
				empty={query.isPending ? "Loading categories…" : "No categories yet"}
				error={error || (query.isError && !query.data ? getErrorMessage(query.error) : undefined)}
				disabled={disabled}
				onChange={onChange}
			/>
			{canManage ? (
				<Button
					small
					kind="soft"
					icon="plus"
					label="Add new category"
					disabled={disabled || !query.data}
					style={{ alignSelf: "flex-start" }}
					onPress={() => {
						setName("")
						setAddError("")
						setAdding(true)
					}}
				/>
			) : null}
			{adding ? (
				<Sheet title="Add new category" onClose={() => setAdding(false)} locked={busy} footer={<Button label={busy ? "Adding…" : "Add"} busy={busy} onPress={() => void add()} />}>
					<TextField
						label="Category name"
						placeholder="New category name"
						autoFocus
						maxLength={MAX_CATEGORY_NAME}
						value={name}
						editable={!busy}
						error={addError}
						onSubmitEditing={() => void add()}
						onChangeText={(text) => {
							setName(text)
							setAddError("")
						}}
					/>
				</Sheet>
			) : null}
		</View>
	)
}
