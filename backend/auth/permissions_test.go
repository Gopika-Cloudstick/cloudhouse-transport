package auth

import "testing"

// There is no difference between the admin and staff: both may do everything.
func TestAdminAndStaffHaveTheSameAccess(t *testing.T) {
	for _, role := range []string{RoleAdmin, RoleStaff} {
		if !CanSignIn(role) {
			t.Errorf("%s should be able to sign in", role)
		}
		if len(PermissionsFor(role)) != len(allPermissions) {
			t.Errorf("%s should have every permission", role)
		}
		for _, p := range allPermissions {
			if !RoleCan(role, p) {
				t.Errorf("%s should have %s", role, p)
			}
		}
	}
	if CanSignIn("customer") || RoleCan("", PermExpenseCreate) {
		t.Error("unknown roles must have no access")
	}
}

func TestPermissionsForReturnsCopy(t *testing.T) {
	list := PermissionsFor(RoleStaff)
	list[0] = ""
	if !RoleCan(RoleStaff, allPermissions[0]) || !RoleCan(RoleAdmin, allPermissions[0]) {
		t.Fatal("PermissionsFor must not expose the internal slice")
	}
}
