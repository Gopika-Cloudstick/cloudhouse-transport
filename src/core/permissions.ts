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
	paymentDelete: "payment.delete",
	bankView: "bank.view",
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
 * Whether the user may do something, from the list the server sends. The list already leaves out what the business's
 * turned-off modules cover. Nothing is allowed without a list (an old saved session): the app asks the server again
 * at start, and the server decides in any case.
 */
export function userCan(user: AuthUser | null, permission: Permission): boolean {
	if (!user?.permissions) return false
	return user.permissions.includes(permission)
}

/** Whether the business has a module turned on. Sessions from servers without modules have every module. */
export function moduleOn(user: AuthUser | null, key: string): boolean {
	if (!user) return false
	return user.modules ? user.modules.includes(key) : true
}
