import { useState } from "react"
import { Pressable, StyleSheet, Switch, View } from "react-native"
import { KeyboardAwareScrollView } from "react-native-keyboard-controller"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { PERMISSIONS } from "@/core/permissions"
import { cleanText } from "@/core/rules/expense-rules"
import { expenseCategoryService } from "@/core/services/expenseCategoryService"
import type { ExpenseCategory } from "@/core/types/expense-types"
import { confirmAction } from "@/core/utils/confirm"
import { getErrorMessage } from "@/core/utils/error"
import { plural } from "@/core/utils/format"
import { showToast } from "@/core/utils/toast"
import { useCategories, useRefreshOnFocus } from "@/hooks/queries"
import { refreshAfter } from "@/hooks/query-client"
import { usePermission, useUserId } from "@/hooks/use-session"
import { colors, SCREEN_PADDING } from "@/theme/theme"
import { Button, IconButton } from "@/ui/controls"
import { TextField } from "@/ui/fields"
import { BackHeader, Card, ListRow, QueryGate, Screen, StaleNotice, StateMessage } from "@/ui/layout"
import { ActionSheet, Sheet } from "@/ui/sheet"
import { Txt } from "@/ui/text"
import { MAX_CATEGORY_NAME } from "./category-field"

/** Add, rename, switch on or off, and delete expense categories that are not used yet. */
export function CategoriesScreen() {
	const allowed = usePermission(PERMISSIONS.expenseCategoryManage)
	const insets = useSafeAreaInsets()
	const userId = useUserId()
	const query = useCategories()
	const categories = query.data ?? []
	const [newName, setNewName] = useState("")
	const [addError, setAddError] = useState("")
	const [busy, setBusy] = useState(false)
	const [menu, setMenu] = useState<ExpenseCategory | null>(null)
	const [renaming, setRenaming] = useState<ExpenseCategory | null>(null)
	const [editName, setEditName] = useState("")
	const [editError, setEditError] = useState("")
	useRefreshOnFocus(query)
	const inactive = categories.filter((category) => !category.is_active).length

	const add = async () => {
		if (busy) return
		const name = cleanText(newName)
		if (!name) return setAddError("Enter a category name")
		if (name.length > MAX_CATEGORY_NAME) return setAddError(`Category name can be up to ${MAX_CATEGORY_NAME} characters`)
		if (categories.some((category) => category.name.toLowerCase() === name.toLowerCase())) return setAddError("This category already exists")
		setBusy(true)
		try {
			await expenseCategoryService.create(userId, name)
			showToast(`Category ${name} added`)
			setNewName("")
			setAddError("")
			await refreshAfter("categories")
		} catch (problem) {
			setAddError(getErrorMessage(problem))
		}
		setBusy(false)
	}

	const rename = async () => {
		if (!renaming || busy) return
		const name = cleanText(editName)
		if (!name || name === renaming.name) return setRenaming(null)
		setBusy(true)
		try {
			await expenseCategoryService.update(userId, renaming.id, { name })
			showToast("Category renamed")
			setRenaming(null)
			await refreshAfter("categories")
		} catch (problem) {
			setEditError(getErrorMessage(problem))
		}
		setBusy(false)
	}

	const toggle = async (category: ExpenseCategory) => {
		setBusy(true)
		try {
			await expenseCategoryService.update(userId, category.id, { is_active: !category.is_active })
			showToast(`${category.name} ${category.is_active ? "deactivated: it can no longer be chosen for new expenses" : "activated"}`)
			await refreshAfter("categories")
		} catch (problem) {
			showToast(getErrorMessage(problem), "error")
		}
		setBusy(false)
	}

	const remove = async (category: ExpenseCategory) => {
		if (category.expense_count > 0) {
			const used = `${category.expense_count} expense${category.expense_count === 1 ? " uses" : "s use"} it`
			return showToast(`${category.name} cannot be deleted: ${used}. Switch it off to hide it from new expenses`, "error")
		}
		if (!(await confirmAction({ title: "Delete category", message: `Delete the category "${category.name}"?`, confirmLabel: "Delete", danger: true }))) return
		setBusy(true)
		try {
			await expenseCategoryService.remove(userId, category.id)
			showToast(`Category ${category.name} deleted`)
			await refreshAfter("categories")
		} catch (problem) {
			showToast(getErrorMessage(problem), "error")
		}
		setBusy(false)
	}

	if (!allowed) {
		return (
			<Screen header={<BackHeader title="Expense categories" />}>
				<StateMessage icon="lock" text="You do not have permission to do this" />
			</Screen>
		)
	}

	return (
		<Screen header={<BackHeader title="Expense categories" />}>
			<KeyboardAwareScrollView
				showsVerticalScrollIndicator={false}
				showsHorizontalScrollIndicator={false}
				bottomOffset={96}
				keyboardShouldPersistTaps="handled"
				contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + 24 }]}
			>
				<Txt v="muted">Categories that can be chosen when recording an expense. A category that is already used cannot be deleted; switch it off to hide it from new expenses (existing expenses keep it).</Txt>
				<Card style={{ gap: 12 }}>
					<TextField
						label="New category"
						placeholder="New category name"
						maxLength={MAX_CATEGORY_NAME}
						value={newName}
						error={addError}
						onSubmitEditing={() => void add()}
						onChangeText={(text) => {
							setNewName(text)
							setAddError("")
						}}
					/>
					<Button small icon="plus" label="Add category" disabled={busy} onPress={() => void add()} />
				</Card>
				<StaleNotice query={query} />
				<QueryGate query={query}>
					{() =>
						categories.length === 0 ? (
							<StateMessage icon="tag" text="No categories yet." />
						) : (
							<>
								<Txt v="caption">{plural(categories.length, "category", "categories") + (inactive > 0 ? ` · ${inactive} inactive` : "")}</Txt>
								<Card padded={false}>
									{categories.map((category, index) => (
										<ListRow key={category.id} first={index === 0}>
											<View style={{ flex: 1, opacity: category.is_active ? 1 : 0.6 }}>
												<Txt v="strong">{category.name}</Txt>
												<Txt v="caption">{plural(category.expense_count, "expense") + (category.is_active ? "" : " · Inactive")}</Txt>
											</View>
											<Pressable
												accessibilityRole="switch"
												accessibilityLabel={`${category.name} active`}
												accessibilityState={{ checked: category.is_active, disabled: busy }}
												disabled={busy}
												onPress={() => void toggle(category)}
												style={styles.switch}
											>
												<View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
													<Switch value={category.is_active} trackColor={{ false: colors.switchOff, true: colors.accent }} thumbColor="#FFFFFF" ios_backgroundColor={colors.switchOff} />
												</View>
											</Pressable>
											<IconButton kind="plain" icon="more" label={`More actions for ${category.name}`} onPress={() => setMenu(category)} />
										</ListRow>
									))}
								</Card>
							</>
						)
					}
				</QueryGate>
			</KeyboardAwareScrollView>
			{menu ? (
				<ActionSheet
					title={menu.name}
					onClose={() => setMenu(null)}
					actions={[
						{
							label: "Edit",
							icon: "edit",
							onPress: () => {
								setEditName(menu.name)
								setEditError("")
								setRenaming(menu)
							},
						},
						{ label: "Delete", icon: "trash", danger: true, onPress: () => void remove(menu) },
					]}
				/>
			) : null}
			{renaming ? (
				<Sheet title="Rename category" onClose={() => setRenaming(null)} locked={busy} footer={<Button label="Save" busy={busy} onPress={() => void rename()} />}>
					<TextField
						label="Category name"
						autoFocus
						maxLength={MAX_CATEGORY_NAME}
						value={editName}
						editable={!busy}
						error={editError}
						onSubmitEditing={() => void rename()}
						onChangeText={(text) => {
							setEditName(text)
							setEditError("")
						}}
					/>
				</Sheet>
			) : null}
		</Screen>
	)
}

const styles = StyleSheet.create({
	page: { paddingHorizontal: SCREEN_PADDING, paddingTop: 6, gap: 12 },
	switch: { minHeight: 44, justifyContent: "center" },
})
