import { INVOICE_ON_DUE } from "@/core/rules/invoice-rules"
import type { Invoice } from "@/core/types/invoice-types"
import { customerLabel, formatDate, formatMoney } from "@/core/utils/format"
import { invoiceBalance } from "@/core/utils/invoice-balance"

const HOME_COUNTRY_CODE = "971"

/** WhatsApp needs the number with its country code and no symbols. */
export function whatsappNumber(phone: string, country: string): string {
	const digits = phone.replace(/\D/g, "")
	if (!digits) return ""
	if (phone.trim().startsWith("+") || digits.startsWith("00")) return digits.replace(/^00/, "")
	if (country === "UAE" && !digits.startsWith(HOME_COUNTRY_CODE)) return HOME_COUNTRY_CODE + digits.replace(/^0/, "")
	return digits
}

export function shareMessage(invoice: Invoice, companyName: string): string {
	const balance = invoiceBalance(invoice)
	const lines = [
		`Dear ${customerLabel(invoice.customer)},`,
		"",
		`Please find the details of your invoice from ${companyName || "us"}:`,
		`Invoice no: ${invoice.invoice_number}`,
		`Invoice date: ${formatDate(invoice.issue_date)}`,
		invoice.due_date ? `Due date: ${formatDate(invoice.due_date)}` : INVOICE_ON_DUE,
		`Total: ${formatMoney(invoice.total, invoice.currency)}`,
	]
	if (invoice.paid_amount > 0) lines.push(`Paid so far: ${formatMoney(invoice.paid_amount, invoice.currency)}`)
	if (balance > 0) lines.push(`Balance due: ${formatMoney(balance, invoice.currency)}`)
	if (invoice.vehicle?.vehicle_number) lines.push(`Vehicle: ${invoice.vehicle.vehicle_number}`)
	lines.push("", "Thank you for your business.", companyName)
	return lines.join("\n").trim()
}

export function shareSubject(invoice: Invoice, companyName: string): string {
	return `Invoice ${invoice.invoice_number}${companyName ? " from " + companyName : ""}`
}

export function invoiceFileName(invoiceNumber: string): string {
	return `Invoice-${invoiceNumber.replace(/[^\w.-]+/g, "_")}.pdf`
}
