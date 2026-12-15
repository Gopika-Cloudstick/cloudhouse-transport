import { useLocalSearchParams } from "expo-router"

import { ExpenseEditScreen } from "@/features/expenses/expense-edit-screen"

export default function EditExpenseRoute() {
	const { expenseId } = useLocalSearchParams<{ expenseId: string }>()
	return <ExpenseEditScreen expenseId={Number(expenseId)} />
}
