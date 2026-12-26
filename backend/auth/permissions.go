package auth

// RoleStaff is the only business role: every account that works in a business is Staff. It is stored as "mechanic"
// (the existing value); the app and the console call these accounts "Staff". There is no business-level admin: the
// platform's Super Admins are a separate table (platform_admins) with their own sign-in. Migration 0035 turned the
// former "admin" accounts into Staff and allows only this value from then on.
const RoleStaff = "mechanic"

const (
	PermDashboardView = "dashboard.view"
	// PermDashboardFinance is the financial overview on the dashboard: every expense of the company and the net balance.
	PermDashboardFinance = "dashboard.finance"

	PermCustomerView   = "customer.view"
	PermCustomerCreate = "customer.create"
	PermCustomerEdit   = "customer.edit" // includes the customer's vehicles
	PermCustomerDelete = "customer.delete"

	PermInvoiceView   = "invoice.view" // includes the company details printed on an invoice
	PermInvoiceCreate = "invoice.create"
	PermInvoiceEdit   = "invoice.edit"
	PermInvoiceManage = "invoice.manage" // cancel, close (write off the balance) and reopen
	PermInvoiceDelete = "invoice.delete"

	PermPaymentCreate = "payment.create"
	PermPaymentDelete = "payment.delete"

	PermBankView   = "bank.view" // choose a saved bank on a payment or an expense
	PermBankManage = "bank.manage"

	PermExpenseCreate         = "expense.create"
	PermExpenseViewAll        = "expense.view_all"
	PermExpenseViewOwn        = "expense.view_own"
	PermExpenseEdit           = "expense.edit"
	PermExpenseDelete         = "expense.delete"
	PermExpenseCategoryManage = "expense_category.manage"

	PermStaffManage    = "staff.manage"
	PermSettingsManage = "settings.manage" // company settings and the Settings page
)

// allPermissions is everything the app can do.
var allPermissions = []string{
	PermDashboardView, PermDashboardFinance,
	PermCustomerView, PermCustomerCreate, PermCustomerEdit, PermCustomerDelete,
	PermInvoiceView, PermInvoiceCreate, PermInvoiceEdit, PermInvoiceManage, PermInvoiceDelete,
	PermPaymentCreate, PermPaymentDelete, PermBankView, PermBankManage,
	PermExpenseCreate, PermExpenseViewAll, PermExpenseViewOwn, PermExpenseEdit, PermExpenseDelete,
	PermExpenseCategoryManage, PermStaffManage, PermSettingsManage,
}

// rolePermissions is the single list of what each role may do. The login and session responses send it to the frontend
// (filtered by the business's modules), which only reads it; routes check it with Require (or Can inside a handler).
// Staff may do everything in their own business; any other role (none exists) cannot sign in.
var rolePermissions = map[string][]string{
	RoleStaff: allPermissions,
}

// CanSignIn reports whether accounts with this role may sign in.
func CanSignIn(role string) bool {
	_, ok := rolePermissions[role]
	return ok
}

// PermissionsFor returns a copy of the permissions of a role (empty for an unknown role).
func PermissionsFor(role string) []string {
	return append([]string{}, rolePermissions[role]...)
}

// RoleCan reports whether the role has the permission.
func RoleCan(role, permission string) bool {
	for _, p := range rolePermissions[role] {
		if p == permission {
			return true
		}
	}
	return false
}
