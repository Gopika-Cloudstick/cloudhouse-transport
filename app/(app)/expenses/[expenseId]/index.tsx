import { useLocalSearchParams } from "expo-router"

import { ExpenseDetailScreen } from "@/features/expenses/expense-detail-screen"

export default function ExpenseRoute() {
	const { expenseId } = useLocalSearchParams<{ expenseId: string }>()
	return <ExpenseDetailScreen expenseId={Number(expenseId)} />
}
