package routers_test

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

const (
	platformEmail    = "platform-admin@test.local"
	platformPassword = "PlatformPass2026"
	platform         = "/api/v1/platform"
)

func platformLogin(t *testing.T) string {
	t.Helper()
	res := call(t, "POST", platform+"/login", "", map[string]string{"email": platformEmail, "password": platformPassword})
	if res.Status != 200 {
		t.Fatalf("platform login: %d %v", res.Status, res.Body)
	}
	return data(res)["token"].(string)
}

// provision creates a business through the console API and returns its id and its first staff member's id, email and
// password.
func provision(t *testing.T, token string, overrides map[string]interface{}) (uint, uint, string, string) {
	t.Helper()
	stamp := time.Now().UnixNano()
	email := unique("owner")
	body := map[string]interface{}{
		"name": fmt.Sprintf("Console Test %d", stamp), "code": fmt.Sprintf("console-%d", stamp), "contact_email": "office@example.com",
		"country": "AE", "currency": "AED", "timezone": "Asia/Dubai",
		"staff": map[string]string{"name": "Owner", "email": email, "phone": "0501112222"},
	}
	for key, value := range overrides {
		body[key] = value
	}
	res := call(t, "POST", platform+"/businesses", token, body)
	if res.Status != 200 {
		t.Fatalf("provision: %d %v", res.Status, res.Body)
	}
	business := data(res)["business"].(map[string]interface{})
	first := data(res)["staff"].(map[string]interface{})
	return uint(business["id"].(float64)), uint(first["id"].(float64)), email, data(res)["password"].(string)
}

func appLogin(t *testing.T, email, password string) (result, string) {
	t.Helper()
	res := call(t, "POST", "/api/v1/login", "", map[string]string{"email": email, "password": password})
	token, _ := data(res)["token"].(string)
	return res, token
}

func auditActions(t *testing.T, businessID uint) []string {
	t.Helper()
	var actions []string
	config.DB.Raw("SELECT action FROM platform_audit_log WHERE business_id = ? ORDER BY id", businessID).Scan(&actions)
	return actions
}

func TestPlatformAuthBoundaries(t *testing.T) {
	if res := call(t, "POST", platform+"/login", "", map[string]string{"email": platformEmail, "password": "wrongPassword1"}); res.Status != http.StatusUnauthorized {
		t.Errorf("wrong platform password: %d", res.Status)
	}
	token := platformLogin(t)
	if res := call(t, "GET", platform+"/session", token, nil); res.Status != 200 || data(res)["admin"].(map[string]interface{})["email"] != platformEmail {
		t.Errorf("platform session: %d %v", res.Status, res.Body)
	}
	if _, leaked := data(call(t, "GET", platform+"/session", token, nil))["admin"].(map[string]interface{})["password_hash"]; leaked {
		t.Error("platform password hash returned")
	}
	adminID, businessToken := createAdmin(t)

	// every platform route needs a platform token: none, a business token or a forged one are refused
	forged := businessToken[:strings.LastIndex(businessToken, ".")] + ".x"
	for _, route := range server.Routes() {
		if !strings.HasPrefix(route.Path, platform+"/") || route.Path == platform+"/login" {
			continue
		}
		path := strings.NewReplacer(":id", "1", ":uid", strconv.Itoa(int(adminID))).Replace(route.Path)
		for label, tok := range map[string]string{"no token": "", "business token": businessToken, "forged token": forged} {
			if res := call(t, route.Method, path, tok, map[string]string{}); res.Status != http.StatusUnauthorized {
				t.Errorf("%s on %s %s: %d", label, route.Method, route.Path, res.Status)
			}
		}
	}
	// and a platform token opens no business route
	for _, route := range server.Routes() {
		if !strings.HasPrefix(route.Path, "/api/v1/users/:user_id/") {
			continue
		}
		path := strings.NewReplacer(":user_id", strconv.Itoa(int(adminID)), ":customer_id", "1", ":invoice_id", "1", ":attachment_id", "1", ":id", "1").Replace(route.Path)
		if res := call(t, route.Method, path, token, map[string]string{}); res.Status != http.StatusUnauthorized {
			t.Errorf("platform token on %s %s: %d", route.Method, route.Path, res.Status)
		}
	}
	// a deactivated platform admin's open session stops at once
	var second models.PlatformAdmin
	config.DB.Where("email = ?", platformEmail).First(&second)
	config.DB.Model(&models.PlatformAdmin{}).Where("id = ?", second.ID).Update("is_active", false)
	if res := call(t, "GET", platform+"/session", token, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("deactivated platform admin: %d", res.Status)
	}
	config.DB.Model(&models.PlatformAdmin{}).Where("id = ?", second.ID).Update("is_active", true)
	var logins int64
	config.DB.Model(&models.PlatformAudit{}).Where("action = 'platform.login' AND admin_id = ?", second.ID).Count(&logins)
	if logins == 0 {
		t.Error("platform sign-in is not in the audit log")
	}
}

func TestProvisionBusiness(t *testing.T) {
	token := platformLogin(t)
	businessID, adminID, email, password := provision(t, token, map[string]interface{}{
		"currency": "SAR", "timezone": "Asia/Riyadh", "tax_label": "VAT", "tax_id_label": "VAT No", "invoice_prefix": "SA",
	})

	// everything was created, in the new business only
	var business models.Business
	config.DB.Omit("logo").First(&business, businessID)
	if business.Status != "active" || business.Currency != "SAR" || business.Timezone != "Asia/Riyadh" || business.CreatedByAdmin == nil {
		t.Errorf("business: %+v", business)
	}
	var setting models.Setting
	config.DB.Where("business_id = ?", businessID).First(&setting)
	if setting.CompanyName != business.Name || setting.InvoicePrefix != "SA" || setting.TaxIDLabel != "VAT No" || setting.NextInvoiceNumber != 1 {
		t.Errorf("settings: %+v", setting)
	}
	var categories []string
	config.DB.Raw("SELECT name FROM expense_categories WHERE business_id = ? ORDER BY id", businessID).Scan(&categories)
	if len(categories) != 8 || categories[0] != "Fuel" || categories[7] != "Other" {
		t.Errorf("categories: %v", categories)
	}
	var membership models.BusinessMembership
	config.DB.Where("user_id = ?", adminID).First(&membership)
	if membership.BusinessID != businessID || membership.Role != auth.RoleStaff || !membership.IsActive {
		t.Errorf("membership: %+v", membership)
	}
	if actions := auditActions(t, businessID); len(actions) != 1 || actions[0] != "business.create" {
		t.Errorf("audit: %v", actions)
	}

	// the new admin signs in to the app with the one-time password and works in a SAR business
	res, appToken := appLogin(t, email, password)
	if res.Status != 200 {
		t.Fatalf("new admin sign-in: %d %v", res.Status, res.Body)
	}
	base := "/api/v1/users/" + strconv.Itoa(int(adminID))
	if res := call(t, "GET", base+"/expense-category", appToken, nil); res.Status != 200 || !strings.Contains(fmt.Sprint(res.Body), "Tolls & Parking") {
		t.Errorf("new business categories: %d", res.Status)
	}
	if dash := data(call(t, "GET", base+"/dashboard", appToken, nil)); dash["currency"] != "SAR" {
		t.Errorf("new business dashboard currency: %v", dash["currency"])
	}

	// conflicts and bad input save nothing
	before := countAll(t)
	dupCode := call(t, "POST", platform+"/businesses", token, map[string]interface{}{"name": "Dup", "code": business.Code,
		"staff": map[string]string{"name": "X", "email": unique("dup")}})
	if dupCode.Status != http.StatusConflict {
		t.Errorf("duplicate code: %d %v", dupCode.Status, dupCode.Body)
	}
	freshCode := fmt.Sprintf("never-%d", time.Now().UnixNano())
	dupEmail := call(t, "POST", platform+"/businesses", token, map[string]interface{}{"name": "Dup", "code": freshCode,
		"staff": map[string]string{"name": "X", "email": email}})
	if dupEmail.Status != http.StatusConflict {
		t.Errorf("duplicate admin email: %d %v", dupEmail.Status, dupEmail.Body)
	}
	for label, body := range map[string]map[string]interface{}{
		"currency": {"name": "Bad", "currency": "XYZ", "staff": map[string]string{"name": "X", "email": unique("bad")}},
		"timezone": {"name": "Bad", "timezone": "Mars/Base", "staff": map[string]string{"name": "X", "email": unique("bad")}},
		"code":     {"name": "Bad", "code": "Bad Code!", "staff": map[string]string{"name": "X", "email": unique("bad")}},
		"staff":    {"name": "Bad", "staff": map[string]string{"name": "", "email": ""}},
		"name":     {"name": " ", "staff": map[string]string{"name": "X", "email": unique("bad")}},
	} {
		if res := call(t, "POST", platform+"/businesses", token, body); res.Status != http.StatusBadRequest {
			t.Errorf("bad %s: %d %v", label, res.Status, res.Body)
		}
	}
	if after := countAll(t); after != before {
		t.Errorf("refused provisioning saved rows: before %v after %v", before, after)
	}

	// a failure half-way (the settings insert breaks) rolls back everything already written in the transaction
	config.DB.Exec(`CREATE OR REPLACE FUNCTION test_fail_settings() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'test failure'; END $$ LANGUAGE plpgsql`)
	config.DB.Exec(`CREATE TRIGGER test_fail_settings BEFORE INSERT ON settings FOR EACH ROW EXECUTE FUNCTION test_fail_settings()`)
	failing := call(t, "POST", platform+"/businesses", token, map[string]interface{}{"name": "Half", "code": freshCode,
		"staff": map[string]string{"name": "X", "email": unique("half")}})
	config.DB.Exec(`DROP TRIGGER IF EXISTS test_fail_settings ON settings`)
	config.DB.Exec(`DROP FUNCTION IF EXISTS test_fail_settings()`)
	if failing.Status != http.StatusBadRequest {
		t.Errorf("failing provisioning: %d %v", failing.Status, failing.Body)
	}
	if after := countAll(t); after != before {
		t.Errorf("a failed provisioning left rows behind: before %v after %v", before, after)
	}
}

func countAll(t *testing.T) string {
	t.Helper()
	var out string
	config.DB.Raw(`SELECT concat_ws(',', (SELECT count(*) FROM businesses), (SELECT count(*) FROM settings), (SELECT count(*) FROM users),
		(SELECT count(*) FROM business_memberships), (SELECT count(*) FROM expense_categories), (SELECT count(*) FROM platform_audit_log))`).Scan(&out)
	return out
}

func TestBusinessLifecycle(t *testing.T) {
	token := platformLogin(t)
	businessID, adminID, email, password := provision(t, token, nil)
	path := platform + "/businesses/" + strconv.Itoa(int(businessID))
	_, appToken := appLogin(t, email, password)
	base := "/api/v1/users/" + strconv.Itoa(int(adminID))
	customer := map[string]interface{}{"name": "Kept", "phone": "0507770000", "vehicles": []map[string]string{}}
	if res := call(t, "POST", base+"/customer", appToken, customer); res.Status != 200 {
		t.Fatalf("create customer: %d %v", res.Status, res.Body)
	}
	data0 := snapshot(t, businessID)

	if res := call(t, "POST", path+"/suspend", token, map[string]string{"reason": ""}); res.Status != http.StatusBadRequest {
		t.Errorf("suspend without reason: %d", res.Status)
	}
	if res := call(t, "POST", path+"/suspend", token, map[string]string{"reason": "Unpaid invoice"}); res.Status != 200 {
		t.Fatalf("suspend: %d %v", res.Status, res.Body)
	}
	if res := call(t, "GET", base+"/session", appToken, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("suspended: open session %d", res.Status)
	}
	if res, _ := appLogin(t, email, password); res.Status != http.StatusForbidden {
		t.Errorf("suspended: sign-in %d", res.Status)
	}
	if res := call(t, "POST", path+"/suspend", token, map[string]string{"reason": "Again please"}); res.Status != http.StatusConflict {
		t.Errorf("suspend twice: %d", res.Status)
	}
	if res := call(t, "POST", path+"/restore", token, map[string]string{"reason": "Not archived"}); res.Status != http.StatusConflict {
		t.Errorf("restore a suspended business: %d", res.Status)
	}
	if res := call(t, "POST", path+"/reactivate", token, map[string]string{"reason": "Invoice paid"}); res.Status != 200 {
		t.Fatalf("reactivate: %d %v", res.Status, res.Body)
	}
	res, appToken := appLogin(t, email, password)
	if res.Status != 200 {
		t.Errorf("reactivated: sign-in %d", res.Status)
	}
	if res := call(t, "POST", path+"/archive", token, map[string]string{"reason": "Customer closed down"}); res.Status != 200 {
		t.Fatalf("archive: %d %v", res.Status, res.Body)
	}
	if res, _ := appLogin(t, email, password); res.Status != http.StatusForbidden {
		t.Errorf("archived: sign-in %d", res.Status)
	}
	code := data(call(t, "GET", path, token, nil))["business"].(map[string]interface{})["code"].(string)
	if list := fmt.Sprint(call(t, "GET", platform+"/businesses?search="+code, token, nil).Body); strings.Contains(list, code) {
		t.Error("an archived business shows in the default list")
	}
	if list := fmt.Sprint(call(t, "GET", platform+"/businesses?status=archived&search="+code, token, nil).Body); !strings.Contains(list, code) {
		t.Error("an archived business is missing from the archived list")
	}
	if res := call(t, "POST", path+"/restore", token, map[string]string{"reason": "Back in business"}); res.Status != 200 {
		t.Fatalf("restore: %d %v", res.Status, res.Body)
	}
	if res, _ := appLogin(t, email, password); res.Status != 200 {
		t.Errorf("restored: sign-in %d", res.Status)
	}
	if data1 := snapshot(t, businessID); stripUsers(data1) != stripUsers(data0) {
		t.Errorf("suspend/archive changed business data")
	}
	want := "business.create,business.suspend,business.reactivate,business.archive,business.restore"
	if got := strings.Join(auditActions(t, businessID), ","); got != want {
		t.Errorf("audit trail %s, want %s", got, want)
	}
	var reason string
	config.DB.Raw("SELECT reason FROM platform_audit_log WHERE business_id = ? AND action = 'business.suspend'", businessID).Scan(&reason)
	if reason != "Unpaid invoice" {
		t.Errorf("suspend reason %q", reason)
	}
	if res := call(t, "GET", platform+"/businesses/999999999", token, nil); res.Status != http.StatusNotFound {
		t.Errorf("unknown business: %d", res.Status)
	}
	// editing details
	if res := call(t, "PATCH", path+"/update", token, map[string]string{"name": "Renamed Console Test", "country": "SA", "contact_email": "new@example.com"}); res.Status != 200 {
		t.Errorf("update: %d %v", res.Status, res.Body)
	}
	if res := call(t, "PATCH", path+"/update", token, map[string]string{"name": "", "country": "SA"}); res.Status != http.StatusBadRequest {
		t.Errorf("update without name: %d", res.Status)
	}
}

// stripUsers drops the users part of a snapshot (signing in updates last_login_at, which is not business data).
func stripUsers(snap string) string {
	parts := strings.Split(snap, "\n--\n")
	return strings.Join(parts[:len(parts)-2], "\n--\n")
}

func TestPlatformUserManagement(t *testing.T) {
	token := platformLogin(t)
	businessID, ownerID, ownerEmail, ownerPassword := provision(t, token, nil)
	users := platform + "/businesses/" + strconv.Itoa(int(businessID)) + "/users"
	owner := users + "/" + strconv.Itoa(int(ownerID))

	// the only staff member cannot be deactivated (nobody could sign in), and roles cannot be changed: there is one
	if res := call(t, "PATCH", owner+"/status", token, map[string]interface{}{"is_active": false, "reason": "Left company"}); res.Status != http.StatusConflict {
		t.Errorf("deactivate last staff member: %d %v", res.Status, res.Body)
	}
	if res := call(t, "PATCH", owner+"/role", token, map[string]string{"role": "admin"}); res.Status != http.StatusNotFound && res.Status != http.StatusMethodNotAllowed {
		t.Errorf("the role route is gone: %d %v", res.Status, res.Body)
	}

	// add staff: without a role, or with the staff role; an admin (or any other role) is refused and nothing is created
	res := call(t, "POST", users, token, map[string]string{"name": "Second Staff", "email": unique("second")})
	if res.Status != 200 || data(res)["user"].(map[string]interface{})["role"] != auth.RoleStaff {
		t.Fatalf("add staff without a role: %d %v", res.Status, res.Body)
	}
	staffEmail := unique("console-staff")
	res = call(t, "POST", users, token, map[string]string{"name": "Console Staff", "email": staffEmail, "role": "mechanic", "phone": "0503334444"})
	if res.Status != 200 {
		t.Fatalf("add staff: %d %v", res.Status, res.Body)
	}
	staffID := strconv.Itoa(int(data(res)["user"].(map[string]interface{})["id"].(float64)))
	staffPassword := data(res)["password"].(string)
	if res := call(t, "POST", users, token, map[string]string{"name": "Dup", "email": strings.ToUpper(staffEmail), "role": "mechanic"}); res.Status != http.StatusConflict {
		t.Errorf("duplicate email: %d", res.Status)
	}
	for _, role := range []string{"admin", "owner"} {
		adminEmail := unique("refused-" + role)
		if res := call(t, "POST", users, token, map[string]string{"name": "Bad", "email": adminEmail, "role": role}); res.Status != http.StatusBadRequest {
			t.Errorf("role %s: %d", role, res.Status)
		}
		var made int64
		config.DB.Raw("SELECT count(*) FROM users WHERE email = ?", adminEmail).Scan(&made)
		if made != 0 {
			t.Errorf("a refused %s account was created", role)
		}
	}
	list := call(t, "GET", users, token, nil)
	rows, _ := list.Body["data"].([]interface{})
	if len(rows) != 3 {
		t.Errorf("user list: %v", list.Body)
	}
	for _, row := range rows {
		if row.(map[string]interface{})["role"] != auth.RoleStaff {
			t.Errorf("every user is staff: %v", row)
		}
	}
	var admins int64
	config.DB.Raw("SELECT count(*) FROM business_memberships WHERE business_id = ? AND role <> ?", businessID, auth.RoleStaff).Scan(&admins)
	if admins != 0 {
		t.Errorf("%d memberships are not staff", admins)
	}

	// now the owner can be deactivated; their open session stops
	_, ownerToken := appLogin(t, ownerEmail, ownerPassword)
	if res := call(t, "PATCH", owner+"/status", token, map[string]interface{}{"is_active": false}); res.Status != http.StatusBadRequest {
		t.Errorf("deactivate without reason: %d", res.Status)
	}
	if res := call(t, "PATCH", owner+"/status", token, map[string]interface{}{"is_active": false, "reason": "Left company"}); res.Status != 200 {
		t.Errorf("deactivate owner: %d %v", res.Status, res.Body)
	}
	if res := call(t, "GET", "/api/v1/users/"+strconv.Itoa(int(ownerID))+"/session", ownerToken, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("deactivated owner session: %d", res.Status)
	}
	if res, _ := appLogin(t, ownerEmail, ownerPassword); res.Status == 200 {
		t.Error("deactivated owner can sign in")
	}

	// reset a password: the new one works, the old one and old sessions stop
	_, staffToken := appLogin(t, staffEmail, staffPassword)
	if res := call(t, "POST", users+"/"+staffID+"/reset-password", token, map[string]string{"reason": ""}); res.Status != http.StatusBadRequest {
		t.Errorf("reset without reason: %d", res.Status)
	}
	res = call(t, "POST", users+"/"+staffID+"/reset-password", token, map[string]string{"reason": "Forgot password"})
	if res.Status != 200 {
		t.Fatalf("reset: %d %v", res.Status, res.Body)
	}
	newPassword := data(res)["password"].(string)
	if res := call(t, "GET", "/api/v1/users/"+staffID+"/session", staffToken, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("old staff session after reset: %d", res.Status)
	}
	if res, _ := appLogin(t, staffEmail, staffPassword); res.Status == 200 {
		t.Error("old password still works")
	}
	if res, _ := appLogin(t, staffEmail, newPassword); res.Status != 200 {
		t.Errorf("new password: %d", res.Status)
	}

	// the session says Staff, with every permission
	_, freshToken := appLogin(t, staffEmail, newPassword)
	session := data(call(t, "GET", "/api/v1/users/"+staffID+"/session", freshToken, nil))
	if session["role"] != auth.RoleStaff || len(session["permissions"].([]interface{})) == 0 {
		t.Errorf("staff session: %v", session)
	}

	// a user of another business is not found through this business
	otherBusiness, otherAdmin, _, _ := provision(t, token, nil)
	_ = otherBusiness
	if res := call(t, "PATCH", users+"/"+strconv.Itoa(int(otherAdmin))+"/status", token, map[string]interface{}{"is_active": false, "reason": "Wrong business"}); res.Status != http.StatusNotFound {
		t.Errorf("other business's user: %d", res.Status)
	}
	actions := strings.Join(auditActions(t, businessID), ",")
	for _, want := range []string{"user.create", "user.status", "user.password_reset"} {
		if !strings.Contains(actions, want) {
			t.Errorf("audit is missing %s: %s", want, actions)
		}
	}
}

func TestPlatformDashboardAndAudit(t *testing.T) {
	token := platformLogin(t)
	businessID, _, _, _ := provision(t, token, nil)
	dash := data(call(t, "GET", platform+"/dashboard", token, nil))
	var businesses, active, invoices int64
	config.DB.Raw("SELECT count(*) FROM businesses").Scan(&businesses)
	config.DB.Raw("SELECT count(*) FROM businesses WHERE status = 'active'").Scan(&active)
	config.DB.Raw("SELECT count(*) FROM invoices").Scan(&invoices)
	counts := dash["businesses"].(map[string]interface{})
	if int64(counts["total"].(float64)) != businesses || int64(counts["by_status"].(map[string]interface{})["active"].(float64)) != active {
		t.Errorf("dashboard business counts %v, database %d/%d", counts, businesses, active)
	}
	if int64(dash["totals"].(map[string]interface{})["invoices"].(float64)) != invoices {
		t.Errorf("dashboard invoices %v, database %d", dash["totals"], invoices)
	}
	if recent := dash["recent_businesses"].([]interface{}); len(recent) == 0 || uint(recent[0].(map[string]interface{})["id"].(float64)) != businessID {
		t.Errorf("newest business is not first in recent businesses")
	}
	audit := data(call(t, "GET", platform+"/audit-log?business_id="+strconv.Itoa(int(businessID)), token, nil))
	rows := audit["rows"].([]interface{})
	if len(rows) != 1 || rows[0].(map[string]interface{})["action"] != "business.create" || rows[0].(map[string]interface{})["admin_email"] != platformEmail {
		t.Errorf("audit for the business: %v", audit)
	}
	if detail, ok := rows[0].(map[string]interface{})["detail"].(map[string]interface{}); !ok || detail["after"] == nil {
		t.Errorf("audit detail is not a JSON object: %v", rows[0])
	}
}
