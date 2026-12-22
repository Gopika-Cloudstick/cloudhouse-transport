package auth

import "testing"

// The Business Admin may do everything; Staff do the daily work only.
func TestRolePermissions(t *testing.T) {
	for _, role := range []string{RoleAdmin, RoleStaff} {
		if !CanSignIn(role) {
			t.Errorf("%s should be able to sign in", role)
		}
	}
	for _, p := range allPermissions {
		if !RoleCan(RoleAdmin, p) {
			t.Errorf("admin should have %s", p)
		}
	}
	staffHas := []string{PermDashboardView, PermCustomerView, PermCustomerCreate, PermCustomerEdit, PermInvoiceView, PermInvoiceCreate,
		PermInvoiceEdit, PermPaymentCreate, PermBankView, PermExpenseCreate, PermExpenseViewOwn, PermExpenseEdit}
	staffLacks := []string{PermDashboardFinance, PermCustomerDelete, PermInvoiceManage, PermInvoiceDelete, PermPaymentDelete, PermBankManage,
		PermExpenseViewAll, PermExpenseDelete, PermExpenseCategoryManage, PermStaffManage, PermSettingsManage}
	for _, p := range staffHas {
		if !RoleCan(RoleStaff, p) {
			t.Errorf("staff should have %s", p)
		}
	}
	for _, p := range staffLacks {
		if RoleCan(RoleStaff, p) {
			t.Errorf("staff must not have %s", p)
		}
	}
	if len(staffHas)+len(staffLacks) != len(allPermissions) {
		t.Errorf("every permission must be decided for staff: %d + %d != %d", len(staffHas), len(staffLacks), len(allPermissions))
	}
	if CanSignIn("customer") || RoleCan("", PermExpenseCreate) {
		t.Error("unknown roles must have no access")
	}
}

func TestPermissionsForReturnsCopy(t *testing.T) {
	list := PermissionsFor(RoleStaff)
	list[0] = ""
	if !RoleCan(RoleStaff, staffPermissions[0]) || !RoleCan(RoleAdmin, allPermissions[0]) {
		t.Fatal("PermissionsFor must not expose the internal slice")
	}
}
