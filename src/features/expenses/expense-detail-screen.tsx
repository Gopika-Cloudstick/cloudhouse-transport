import { router } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { PERMISSIONS } from "@/core/permissions"
import { expenseService } from "@/core/services/expenseService"
import type { Expense } from "@/core/types/expense-types"
import { confirmAction } from "@/core/utils/confirm"
import { getErrorMessage } from "@/core/utils/error"
import { formatDate, formatDateTime, formatMoney } from "@/core/utils/format"
import { showToast } from "@/core/utils/toast"
import { useExpense, useRefreshOnFocus } from "@/hooks/queries"
import { refreshAfter } from "@/hooks/query-client"
import { leave } from "@/hooks/use-form-save"
import { usePermission, useUserId } from "@/hooks/use-session"
import { Button, IconTile, Row } from "@/ui/controls"
import { BackHeader, BottomBar, Card, DetailRow, QueryGate, Screen, ScrollPage, SectionHeader, StaleNotice } from "@/ui/layout"
import { Txt } from "@/ui/text"
import { SavedAttachmentRow } from "./attachment-row"
import { categoryLook, creatorName } from "./expense-card"

export function ExpenseDetailScreen({ expenseId }: { expenseId: number }) {
	const userId = useUserId()
	const canEdit = usePermission(PERMISSIONS.expenseEdit)
	const canDelete = usePermission(PERMISSIONS.expenseDelete)
	const query = useExpense(expenseId)
	const [deleting, setDeleting] = useState(false)
	useRefreshOnFocus(query)
	const expense = query.data

	const remove = async () => {
		if (!expense) return
		const message = `Delete the expense "${expense.description}" of ${formatMoney(expense.amount)} dated ${formatDate(expense.expense_date)}? This cannot be undone.`
		if (!(await confirmAction({ title: "Delete expense", message, confirmLabel: "Delete", danger: true }))) return
		setDeleting(true)
		try {
			await expenseService.remove(userId, expense.id)
			showToast("Expense deleted")
			leave()
			void refreshAfter("expenses")
		} catch (problem) {
			showToast(getErrorMessage(problem), "error")
			setDeleting(false)
		}
	}

	return (
		<Screen header={<BackHeader title="Expense details" />}>
			<ScrollPage refresh={query.refetch}>
				<StaleNotice query={query} />
				<QueryGate query={query} notFound="This expense no longer exists">
					{() => (expense ? <Details expense={expense} /> : null)}
				</QueryGate>
			</ScrollPage>
			{expense && (canEdit || canDelete) ? (
				<BottomBar>
					{canDelete ? <Button kind="dangerOutline" icon="trash" label="Delete" busy={deleting} onPress={() => void remove()} style={{ flex: 1 }} /> : null}
					{canEdit ? <Button icon="edit" label="Edit" disabled={deleting} onPress={() => router.push(`/expenses/${expense.id}/edit`)} style={{ flex: 1 }} /> : null}
				</BottomBar>
			) : null}
		</Screen>
	)
}

function Details({ expense }: { expense: Expense }) {
	const look = categoryLook(expense.category_name)
	const attachments = expense.attachments ?? []
	return (
		<>
			<Card hero>
				<Row style={{ justifyContent: "flex-start" }}>
					<IconTile icon={look.icon} tone={look.tone} />
					<View style={{ flex: 1 }}>
						<Txt v="strong">{expense.category_name}</Txt>
						<Txt v="caption">{formatDate(expense.expense_date)}</Txt>
					</View>
				</Row>
				<Txt v="amountXL" adjustsFontSizeToFit numberOfLines={1} style={{ marginTop: 14 }}>
					{formatMoney(expense.amount)}
				</Txt>
				<Txt selectable style={{ marginTop: 6 }}>
					{expense.description}
				</Txt>
			</Card>
			<Card>
				<DetailRow label="Payment mode" value={expense.mode + (expense.bank_name ? ` (${expense.bank_name})` : "")} />
				<DetailRow label="Reference" value={expense.reference || "—"} />
				<DetailRow label="Remarks / notes" value={expense.notes || "—"} />
				<DetailRow label="Recorded by" value={[creatorName(expense), formatDateTime(expense.created_at)].filter(Boolean).join(" · ")} />
				{expense.updated_by_name ? <DetailRow label="Last edited by" value={`${expense.updated_by_name} · ${formatDateTime(expense.updated_at)}`} /> : null}
			</Card>
			<SectionHeader title="Attachments" />
			{attachments.length > 0 ? (
				<Card padded={false}>
					{attachments.map((attachment) => (
						<SavedAttachmentRow key={attachment.id} attachment={attachment} />
					))}
				</Card>
			) : (
				<Txt v="muted">No files attached</Txt>
			)}
		</>
	)
}
