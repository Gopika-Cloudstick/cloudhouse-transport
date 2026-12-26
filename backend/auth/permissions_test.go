package auth

import "testing"

// Staff is the only business role, and may do everything in its business. The former business "admin" role is gone:
// such an account cannot sign in (migration 0035 turned every one of them into Staff).
func TestRolePermissions(t *testing.T) {
	if !CanSignIn(RoleStaff) {
		t.Error("staff should be able to sign in")
	}
	for _, p := range allPermissions {
		if !RoleCan(RoleStaff, p) {
			t.Errorf("staff should have %s", p)
		}
	}
	if len(PermissionsFor(RoleStaff)) != len(allPermissions) {
		t.Errorf("staff has %d permissions, want all %d", len(PermissionsFor(RoleStaff)), len(allPermissions))
	}
	for _, role := range []string{"admin", "customer", ""} {
		if CanSignIn(role) || RoleCan(role, PermExpenseCreate) || len(PermissionsFor(role)) != 0 {
			t.Errorf("role %q must have no access", role)
		}
	}
}

func TestPermissionsForReturnsCopy(t *testing.T) {
	list := PermissionsFor(RoleStaff)
	list[0] = ""
	if !RoleCan(RoleStaff, allPermissions[0]) {
		t.Fatal("PermissionsFor must not expose the internal slice")
	}
}
