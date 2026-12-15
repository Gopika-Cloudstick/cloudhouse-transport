import type { Payment } from "@/core/types/payment-types"
import { formatMoney, toDateInput, todayInput } from "@/core/utils/format"
import { round2 } from "@/core/utils/invoice-calc"
import { collectErrors } from "@/core/utils/validation"
import type { FormErrors } from "@/core/utils/validation"

export type PaymentType = "full" | "partial"
export type PaymentField = "amount" | "paidOn"

export function earliestPaymentDate(issueDate: string): string {
	return toDateInput(issueDate)
}

/** Today, or the invoice date when the invoice is dated later than today. */
export function defaultPaymentDate(issueDate: string): string {
	const earliest = earliestPaymentDate(issueDate)
	return todayInput() < earliest ? earliest : todayInput()
}

export interface PaymentMath {
	value: number
	remaining: number
	clearsInvoice: boolean
	/** Closing only makes sense for a partial payment that leaves a balance behind. */
	canClose: boolean
	exceedsBalance: boolean
}

export function paymentMath(type: PaymentType, amount: string, balance: number, mayClose: boolean): PaymentMath {
	const value = type === "full" ? balance : Number(amount)
	const remaining = round2(balance - (value > 0 ? value : 0))
	const clearsInvoice = remaining <= 0
	return {
		value,
		remaining,
		clearsInvoice,
		canClose: mayClose && type === "partial" && !clearsInvoice && value > 0 && value <= balance,
		exceedsBalance: type === "partial" && amount.trim() !== "" && value > balance,
	}
}

export function checkPayment(type: PaymentType, amount: string, balance: number, paidOn: string, issueDate: string): FormErrors<PaymentField> {
	const value = type === "full" ? balance : Number(amount)
	return collectErrors<PaymentField>({
		amount:
			type === "full"
				? ""
				: amount.trim() === ""
					? "Amount is required"
					: !(value > 0) || value > balance
						? "Amount must be more than 0 and not more than the balance due"
						: !Number.isInteger(value) && value !== balance
							? "Enter a whole number (use Full payment to pay the exact balance)"
							: "",
		paidOn: paidOn === "" ? "Date is required" : paidOn > todayInput() ? "Payment date cannot be in the future" : paidOn < earliestPaymentDate(issueDate) ? "Payment date cannot be before the invoice date" : "",
	})
}

export function paymentResultText(type: PaymentType, math: PaymentMath, balance: number, willClose: boolean): string {
	const clears = "This clears the balance. The invoice will be marked Paid"
	if (type === "full") return clears
	if (!(math.value > 0) || math.value > balance) return "Enter the amount you are paying now"
	if (math.clearsInvoice) return clears
	if (willClose) return `Invoice will be closed. ${formatMoney(math.remaining)} is written off`
	return `Balance left after this payment: ${formatMoney(math.remaining)}`
}

/** Every payment with the balance left after it, in the order the server sends them. */
export function runningBalances(total: number, payments: Payment[]): { payment: Payment; after: number }[] {
	let running = total
	return payments.map((payment) => {
		running = Math.max(0, round2(running - payment.amount))
		return { payment, after: running }
	})
}
