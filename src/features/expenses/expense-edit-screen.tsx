import { useState } from "react"

import { PERMISSIONS } from "@/core/permissions"
import type { Expense } from "@/core/types/expense-types"
import { useExpense } from "@/hooks/queries"
import { usePermission } from "@/hooks/use-session"
import { BackHeader, Loading, QueryGate, Screen, StateMessage } from "@/ui/layout"
import { ExpenseForm } from "./expense-form"

export function ExpenseCreateScreen() {
	if (!usePermission(PERMISSIONS.expenseCreate)) return <NotAllowed title="Add expense" />
	return <ExpenseForm expense={null} />
}

export function ExpenseEditScreen({ expenseId }: { expenseId: number }) {
	const canEdit = usePermission(PERMISSIONS.expenseEdit)
	const query = useExpense(expenseId)
	// taken once: a later reload must not replace what is being typed
	const [start, setStart] = useState<Expense | null>(null)
	if (!canEdit) return <NotAllowed title="Edit expense" />
	if (start) return <ExpenseForm expense={start} />
	// the form starts from the newest saved version, not from an older copy kept on the phone
	if (query.data && (query.isFetchedAfterMount || !query.isFetching)) setStart(query.data)
	return (
		<Screen header={<BackHeader title="Edit expense" icon="close" />}>
			{query.data ? (
				<Loading />
			) : (
				<QueryGate query={query} notFound="This expense no longer exists">
					{() => null}
				</QueryGate>
			)}
		</Screen>
	)
}

function NotAllowed({ title }: { title: string }) {
	return (
		<Screen header={<BackHeader title={title} icon="close" />}>
			<StateMessage icon="lock" text="You do not have permission to do this" />
		</Screen>
	)
}
