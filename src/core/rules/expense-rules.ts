import { todayInput } from "@/core/utils/format"
import { collectErrors } from "@/core/utils/validation"
import type { FormErrors } from "@/core/utils/validation"

// Same rules as the server (backend/controllers/expense.go cleanExpenseInput).
export type ExpenseField = "date" | "category" | "description" | "amount" | "reference" | "notes"

export const EARLIEST_EXPENSE_DATE = "2000-01-01"
const MAX_AMOUNT = 999999999999.99

export function amountError(value: string): string {
	if (value.trim() === "") return "Amount is required"
	const amount = Number(value)
	if (!Number.isFinite(amount) || amount <= 0) return "Amount must be greater than 0"
	if (!/^\d+(\.\d{1,2})?$/.test(value.trim())) return "Amount can have at most 2 decimal places"
	if (amount > MAX_AMOUNT) return "Amount is too large"
	return ""
}

/** Trims and turns every run of spaces or line breaks into one space. */
export function cleanText(value: string): string {
	return value.trim().replace(/\s+/g, " ")
}

export function checkExpense(form: { date: string; categoryId: string; description: string; amount: string; reference: string; notes: string }): FormErrors<ExpenseField> {
	const description = cleanText(form.description)
	return collectErrors<ExpenseField>({
		date: form.date === "" ? "Date is required" : form.date > todayInput() ? "Expense date cannot be in the future" : form.date < EARLIEST_EXPENSE_DATE ? "Expense date is too far in the past" : "",
		category: form.categoryId === "" ? "Please choose a category" : "",
		description: description === "" ? "Description is required" : description.length > 200 ? "Description can be up to 200 characters" : "",
		amount: amountError(form.amount),
		reference: form.reference.trim().length > 100 ? "Reference can be up to 100 characters" : "",
		notes: form.notes.trim().length > 500 ? "Notes can be up to 500 characters" : "",
	})
}
