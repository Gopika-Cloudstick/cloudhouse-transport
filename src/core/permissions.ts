import type { AuthUser } from "@/core/types/auth-types"

// Mirrors the permission names in backend/auth/permissions.go. The server decides; the app only hides what would be refused.
export const PERMISSIONS = {
	dashboardView: "dashboard.view",
	dashboardFinance: "dashboard.finance",
	customerView: "customer.view",
	customerCreate: "customer.create",
	customerEdit: "customer.edit",
	customerDelete: "customer.delete",
	invoiceView: "invoice.view",
	invoiceCreate: "invoice.create",
	invoiceEdit: "invoice.edit",
	invoiceManage: "invoice.manage",
	invoiceDelete: "invoice.delete",
	paymentCreate: "payment.create",
	bankManage: "bank.manage",
	expenseCreate: "expense.create",
	expenseViewAll: "expense.view_all",
	expenseViewOwn: "expense.view_own",
	expenseEdit: "expense.edit",
	expenseDelete: "expense.delete",
	expenseCategoryManage: "expense_category.manage",
	staffManage: "staff.manage",
	settingsManage: "settings.manage",
} as const

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS]

/**
 * Whether the user may do something, from the list the server sends. Today the admin and staff both hold every
 * permission. A session without a list allows everything and lets the server decide, like the web app.
 */
export function userCan(user: AuthUser | null, permission: Permission): boolean {
	if (!user) return false
	return user.permissions ? user.permissions.includes(permission) : true
}
