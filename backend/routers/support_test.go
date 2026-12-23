package routers_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/common"
	"cloudhouse-transport/config"
	"cloudhouse-transport/controllers"
	"cloudhouse-transport/models"
)

// loginAs asks the console for a support code and returns the response.
func loginAs(t *testing.T, token string, businessID uint, body map[string]interface{}) result {
	t.Helper()
	return call(t, "POST", fmt.Sprintf("%s/businesses/%d/login-as", platform, businessID), token, body)
}

// supportSession starts a read (or write) session and exchanges its code; it returns the session id and support token.
func supportSession(t *testing.T, token string, businessID uint, body map[string]interface{}) (uint, string) {
	t.Helper()
	res := loginAs(t, token, businessID, body)
	if res.Status != 200 {
		t.Fatalf("login-as: %d %v", res.Status, res.Body)
	}
	code := data(res)["code"].(string)
	id := uint(data(res)["session"].(map[string]interface{})["id"].(float64))
	ex := call(t, "POST", "/api/v1/login/support", "", map[string]string{"code": code})
	if ex.Status != 200 {
		t.Fatalf("exchange: %d %v", ex.Status, ex.Body)
	}
	return id, data(ex)["token"].(string)
}

func sessionRow(t *testing.T, id uint) models.ImpersonationSession {
	t.Helper()
	var session models.ImpersonationSession
	if err := config.DB.First(&session, id).Error; err != nil {
		t.Fatal(err)
	}
	return session
}

func supportActions(t *testing.T, sessionID uint) []string {
	t.Helper()
	var actions []string
	config.DB.Raw("SELECT action FROM platform_audit_log WHERE impersonation_id = ? ORDER BY id", sessionID).Scan(&actions)
	return actions
}

func count(list []string, want string) int {
	n := 0
	for _, item := range list {
		if item == want {
			n++
		}
	}
	return n
}

const readReason = "Customer reported wrong invoice totals"

func TestLoginAsRequestRules(t *testing.T) {
	token := platformLogin(t)
	businessA, adminA, _, _ := provision(t, token, nil)
	businessB, adminB, _, _ := provision(t, token, nil)

	bad := []struct {
		name   string
		body   map[string]interface{}
		status int
	}{
		{"write without any reason", map[string]interface{}{"mode": "write", "write_reason": "Fix a typo in a customer name", "password": platformPassword}, http.StatusBadRequest},
		{"short reason", map[string]interface{}{"reason": "too short"}, http.StatusBadRequest},
		{"unknown mode", map[string]interface{}{"reason": readReason, "mode": "admin"}, http.StatusBadRequest},
		{"write without its reason", map[string]interface{}{"reason": readReason, "mode": "write", "password": platformPassword}, http.StatusBadRequest},
		{"write without password", map[string]interface{}{"reason": readReason, "mode": "write", "write_reason": "Fix a typo in a customer name"}, http.StatusForbidden},
		{"write with a wrong password", map[string]interface{}{"reason": readReason, "mode": "write", "write_reason": "Fix a typo in a customer name", "password": "WrongPass2026"}, http.StatusForbidden},
		{"a member of another business", map[string]interface{}{"reason": readReason, "target_user_id": adminB}, http.StatusConflict},
		{"no such user", map[string]interface{}{"reason": readReason, "target_user_id": 999999999}, http.StatusConflict},
	}
	for _, c := range bad {
		if res := loginAs(t, token, businessA, c.body); res.Status != c.status {
			t.Errorf("%s: %d %v, want %d", c.name, res.Status, res.Body, c.status)
		}
	}
	var sessions int64
	config.DB.Model(&models.ImpersonationSession{}).Where("business_id = ?", businessA).Count(&sessions)
	if sessions != 0 {
		t.Errorf("refused requests created %d sessions", sessions)
	}
	// only with a platform token
	if res := loginAs(t, "", businessA, map[string]interface{}{"reason": readReason}); res.Status != http.StatusUnauthorized {
		t.Errorf("login-as without a token: %d", res.Status)
	}

	// the code: 8 characters, shown once, stored only as a keyed hash, and never written to the audit log
	res := loginAs(t, token, businessA, map[string]interface{}{"reason": readReason})
	if res.Status != 200 {
		t.Fatalf("login-as: %d %v", res.Status, res.Body)
	}
	code := data(res)["code"].(string)
	session := data(res)["session"].(map[string]interface{})
	if len(code) != auth.SupportCodeLength || session["code_hash"] != nil || uint(session["target_user_id"].(float64)) != adminA || session["mode"] != "read" {
		t.Errorf("login-as answer: %v", data(res))
	}
	var leaks int64
	config.DB.Raw("SELECT count(*) FROM impersonation_sessions WHERE code_hash = ? OR code_hash ILIKE ?", code, "%"+code+"%").Scan(&leaks)
	config.DB.Raw("SELECT count(*) + ? FROM platform_audit_log WHERE detail::text ILIKE ? OR reason ILIKE ?", leaks, "%"+code+"%", "%"+code+"%").Scan(&leaks)
	if leaks != 0 {
		t.Error("the code is stored or logged in plain text")
	}
	id := uint(session["id"].(float64))
	if actions := supportActions(t, id); count(actions, auth.AuditSupportRequest) != 1 {
		t.Errorf("request not audited: %v", actions)
	}
	// a new code replaces the earlier unused one; a read-only code needs no reason (one click in the console, as in POS)
	again := loginAs(t, token, businessA, map[string]interface{}{})
	if sessionRow(t, id).EndedBy != auth.EndedByReplaced {
		t.Error("an unused earlier code was not replaced")
	}
	if ex := call(t, "POST", "/api/v1/login/support", "", map[string]string{"code": code}); ex.Status != http.StatusUnauthorized {
		t.Errorf("replaced code: %d", ex.Status)
	}
	// typed loosely (lower case, with a dash) it still works, once
	newCode := data(again)["code"].(string)
	loose := strings.ToLower(newCode[:4] + "-" + newCode[4:])
	if ex := call(t, "POST", "/api/v1/login/support", "", map[string]string{"code": loose}); ex.Status != 200 {
		t.Fatalf("exchange: %d %v", ex.Status, ex.Body)
	}
	if ex := call(t, "POST", "/api/v1/login/support", "", map[string]string{"code": newCode}); ex.Status != http.StatusUnauthorized {
		t.Errorf("second use of a code: %d, want 401", ex.Status)
	}
	for _, guess := range []string{"", "AAAAAAAA", "SHORT", strings.Repeat("Z", 40)} {
		if ex := call(t, "POST", "/api/v1/login/support", "", map[string]string{"code": guess}); ex.Status != http.StatusUnauthorized {
			t.Errorf("guess %q: %d", guess, ex.Status)
		}
	}

	// an expired code is refused, and maintenance closes it with an audit row
	res = loginAs(t, token, businessB, map[string]interface{}{"reason": readReason})
	expiredID := uint(data(res)["session"].(map[string]interface{})["id"].(float64))
	config.DB.Exec("UPDATE impersonation_sessions SET code_expires_at = ? WHERE id = ?", time.Now().UTC().Add(-time.Second), expiredID)
	if ex := call(t, "POST", "/api/v1/login/support", "", map[string]string{"code": data(res)["code"].(string)}); ex.Status != http.StatusUnauthorized {
		t.Errorf("expired code: %d", ex.Status)
	}
	controllers.RunMaintenance(time.Now().UTC())
	if row := sessionRow(t, expiredID); row.EndedBy != auth.EndedByExpired || count(supportActions(t, expiredID), auth.AuditSupportEnd) != 1 {
		t.Errorf("expired code: ended by %q, audit %v", row.EndedBy, supportActions(t, expiredID))
	}

	// a suspended business cannot be entered, and a code made before the suspension no longer starts
	res = loginAs(t, token, businessB, map[string]interface{}{"reason": readReason})
	pending := data(res)["code"].(string)
	if s := call(t, "POST", fmt.Sprintf("%s/businesses/%d/suspend", platform, businessB), token, map[string]string{"reason": "Unpaid invoices"}); s.Status != 200 {
		t.Fatalf("suspend: %d", s.Status)
	}
	if ex := call(t, "POST", "/api/v1/login/support", "", map[string]string{"code": pending}); ex.Status == 200 {
		t.Error("a code of a suspended business started a session")
	}
	if res := loginAs(t, token, businessB, map[string]interface{}{"reason": readReason}); res.Status != http.StatusConflict {
		t.Errorf("login-as into a suspended business: %d", res.Status)
	}
}

func TestSupportSessionAccess(t *testing.T) {
	token := platformLogin(t)
	businessA, adminA, emailA, passwordA := provision(t, token, nil)
	_, adminAToken := appLogin(t, emailA, passwordA)
	a := appPath(adminA)
	otherID, otherToken := createAdmin(t) // business 1
	customer := idOf(t, "customer", call(t, "POST", a+"/customer", adminAToken, map[string]interface{}{"name": "Support Customer", "phone": "0501239999"}))
	otherCustomer := idOf(t, "other customer", call(t, "POST", appPath(otherID)+"/customer", otherToken, map[string]interface{}{"name": "Other Customer", "phone": fmt.Sprintf("05%08d", time.Now().UnixNano()%100000000)}))

	id, support := supportSession(t, token, businessA, map[string]interface{}{"reason": readReason})
	before := snapshot(t, businessA)

	// the session says who is acting, in which mode and until when
	session := data(call(t, "GET", a+"/session", support, nil))
	imp, _ := session["impersonation"].(map[string]interface{})
	if imp == nil || imp["admin_email"] != platformEmail || imp["mode"] != "read" || uint(session["id"].(float64)) != adminA {
		t.Fatalf("session: %v", session)
	}
	if normal := data(call(t, "GET", a+"/session", adminAToken, nil)); normal["impersonation"] != nil {
		t.Error("a normal session reports a support session")
	}
	// reads work; every change is refused in read mode, and nothing changes
	if res := call(t, "GET", a+"/customer/"+customer, support, nil); res.Status != 200 {
		t.Errorf("support read: %d", res.Status)
	}
	for _, w := range []struct{ method, path string }{
		{"POST", "/customer"}, {"PATCH", "/customer/" + customer + "/update"}, {"DELETE", "/customer/" + customer + "/delete"}, {"PATCH", "/setting/update"},
	} {
		res := call(t, w.method, a+w.path, support, map[string]interface{}{"name": "Changed"})
		if res.Status != http.StatusForbidden || !strings.Contains(fmt.Sprint(res.Body["error"]), "read-only") {
			t.Errorf("read-only %s %s: %d %v", w.method, w.path, res.Status, res.Body)
		}
	}
	if after := snapshot(t, businessA); after != before {
		t.Error("a read-only support session changed data")
	}
	// isolation, module and permission rules still apply
	if res := call(t, "GET", a+"/customer/"+otherCustomer, support, nil); res.Status != http.StatusNotFound {
		t.Errorf("another business's customer through support: %d, want 404", res.Status)
	}
	if res := call(t, "GET", appPath(otherID)+"/customer", support, nil); res.Status != http.StatusForbidden {
		t.Errorf("another user's path with a support token: %d, want 403", res.Status)
	}
	modulesPath := fmt.Sprintf("%s/businesses/%d/modules", platform, businessA)
	call(t, "PUT", modulesPath, token, map[string]interface{}{"enabled": []string{"dashboard", "customers", "invoices", "staff"}})
	if res := call(t, "GET", a+"/expense", support, nil); res.Status != http.StatusForbidden {
		t.Errorf("turned-off module through support: %d, want 403", res.Status)
	}
	call(t, "PUT", modulesPath, token, map[string]interface{}{"enabled": []string{"dashboard", "customers", "invoices", "staff", "expenses"}})
	// a support token never opens the console, and a console token never opens the app
	if res := call(t, "GET", platform+"/session", support, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("support token on the console: %d", res.Status)
	}
	if res := call(t, "GET", a+"/session", token, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("console token on the app: %d", res.Status)
	}
	// forged tokens: a normal token naming a session, and a support token without one
	forge := func(aud []string, imp uint) string {
		claims := auth.CustomClaims{UserID: int(adminA), Role: auth.RoleStaff, Impersonation: imp,
			RegisteredClaims: jwt.RegisteredClaims{Audience: aud, ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour))}}
		signed, _ := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(strings.Repeat("t", 40)))
		return signed
	}
	for name, forged := range map[string]string{"imp without audience": forge(nil, id), "support audience without imp": forge([]string{auth.SupportAudience}, 0), "unknown session": forge([]string{auth.SupportAudience}, 999999999)} {
		if res := call(t, "GET", a+"/session", forged, nil); res.Status != http.StatusUnauthorized {
			t.Errorf("%s: %d, want 401", name, res.Status)
		}
	}

	// every request is in the audit log, denials marked, with the real actor and the member acted as kept apart
	actions := supportActions(t, id)
	if count(actions, auth.AuditSupportStart) != 1 || count(actions, auth.AuditSupportAccess) < 3 || count(actions, auth.AuditSupportDenied) != 4 {
		t.Errorf("support audit: %v", actions)
	}
	var row models.PlatformAudit
	config.DB.Where("impersonation_id = ? AND action = ?", id, auth.AuditSupportDenied).First(&row)
	if row.AdminEmail != platformEmail || row.BusinessID == nil || *row.BusinessID != businessA || !strings.Contains(string(row.Detail), `"acting_as"`) || !strings.Contains(string(row.Detail), `"read_only"`) {
		t.Errorf("denied audit row: %+v", row)
	}

	// the Business Admin sees the session in their history; staff and other businesses do not
	history := call(t, "GET", a+"/support-sessions", adminAToken, nil)
	rows := history.Body["message"].(map[string]interface{})["data"].([]interface{})
	if history.Status != 200 || len(rows) != 1 || rows[0].(map[string]interface{})["reason"] != readReason {
		t.Errorf("business history: %d %v", history.Status, history.Body)
	}
	if other := call(t, "GET", appPath(otherID)+"/support-sessions", otherToken, nil); other.Status != 200 {
		t.Errorf("other business history: %d", other.Status)
	} else {
		for _, r := range other.Body["message"].(map[string]interface{})["data"].([]interface{}) {
			if uint(r.(map[string]interface{})["id"].(float64)) == id {
				t.Error("another business sees this support session")
			}
		}
	}
	staffID, staffToken := staffIn(t, a, adminAToken)
	// every staff member of the business sees its support history
	if res := call(t, "GET", appPath(staffID)+"/support-sessions", staffToken, nil); res.Status != 200 {
		t.Errorf("staff history: %d, want 200", res.Status)
	}

	// the member ends the session from the app: the token stops working at once
	if res := call(t, "POST", a+"/support-session/end", support, nil); res.Status != 200 {
		t.Fatalf("end from the app: %d %v", res.Status, res.Body)
	}
	if res := call(t, "GET", a+"/session", support, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("ended session: %d", res.Status)
	}
	if row := sessionRow(t, id); row.EndedBy != auth.EndedByBusinessUser {
		t.Errorf("ended by %q", row.EndedBy)
	}
	// the end route is only for support tokens
	if res := call(t, "POST", a+"/support-session/end", adminAToken, nil); res.Status != http.StatusBadRequest {
		t.Errorf("end with a normal token: %d", res.Status)
	}
	// the member's normal sign-in is unaffected
	if res := call(t, "GET", a+"/session", adminAToken, nil); res.Status != 200 {
		t.Errorf("normal session after support: %d", res.Status)
	}
}

func TestSupportSessionWriteModeAndEnding(t *testing.T) {
	token := platformLogin(t)
	businessA, adminA, emailA, passwordA := provision(t, token, nil)
	_, adminAToken := appLogin(t, emailA, passwordA)
	a := appPath(adminA)
	write := map[string]interface{}{"reason": readReason, "mode": "write", "write_reason": "Correct the customer's phone number", "password": platformPassword}

	id, support := supportSession(t, token, businessA, write)
	res := call(t, "POST", a+"/customer", support, map[string]interface{}{"name": "Written In Support", "phone": "0501237777"})
	if res.Status != 200 {
		t.Fatalf("write-mode change: %d %v", res.Status, res.Body)
	}
	// always blocked, even in write mode: the member's password and staff accounts
	for _, w := range []struct{ method, path string }{
		{"PATCH", "/password"}, {"POST", "/staff"}, {"PATCH", "/staff/1/update"}, {"PATCH", "/staff/1/reset-password"}, {"DELETE", "/staff/1/delete"},
	} {
		if res := call(t, w.method, a+w.path, support, map[string]interface{}{"current_password": passwordA, "new_password": "Another2pass", "password": "Another2pass"}); res.Status != http.StatusForbidden {
			t.Errorf("write mode %s %s: %d, want 403", w.method, w.path, res.Status)
		}
	}
	actions := supportActions(t, id)
	if count(actions, auth.AuditSupportWrite) != 1 || count(actions, auth.AuditSupportDenied) != 5 {
		t.Errorf("write audit: %v", actions)
	}

	// the console ends it
	if res := call(t, "POST", fmt.Sprintf("%s/impersonations/%d/end", platform, id), token, nil); res.Status != 200 {
		t.Fatalf("console end: %d", res.Status)
	}
	if res := call(t, "GET", a+"/session", support, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("after console end: %d", res.Status)
	}
	if res := call(t, "POST", fmt.Sprintf("%s/impersonations/%d/end", platform, id), token, nil); res.Status != http.StatusConflict {
		t.Errorf("ending twice: %d, want 409", res.Status)
	}

	// 60 minutes is a hard limit
	id, support = supportSession(t, token, businessA, map[string]interface{}{"reason": readReason})
	row := sessionRow(t, id)
	if row.ExpiresAt.Sub(*row.StartedAt) != auth.SupportSessionLifetime {
		t.Errorf("session length %v", row.ExpiresAt.Sub(*row.StartedAt))
	}
	config.DB.Exec("UPDATE impersonation_sessions SET expires_at = ? WHERE id = ?", time.Now().UTC().Add(-time.Second), id)
	if res := call(t, "GET", a+"/session", support, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("expired session: %d", res.Status)
	}
	if row := sessionRow(t, id); row.EndedBy != auth.EndedByExpired {
		t.Errorf("expired session ended by %q", row.EndedBy)
	}

	// the member is deactivated: the session ends
	staffID, staffToken := staffIn(t, a, adminAToken)
	_ = staffToken
	id, support = supportSession(t, token, businessA, map[string]interface{}{"reason": readReason, "target_user_id": staffID})
	if res := call(t, "GET", appPath(staffID)+"/session", support, nil); res.Status != 200 {
		t.Fatalf("support as staff: %d", res.Status)
	}
	// support acts with the member's own permissions (Staff: everything), read-only here: a change is refused
	if res := call(t, "GET", appPath(staffID)+"/staff", support, nil); res.Status != 200 {
		t.Errorf("support as staff reading the staff list: %d, want 200", res.Status)
	}
	if res := call(t, "POST", appPath(staffID)+"/bank", support, map[string]string{"name": unique("Read-only bank")}); res.Status != http.StatusForbidden {
		t.Errorf("a read-only support session making a change: %d, want 403", res.Status)
	}
	call(t, "PATCH", fmt.Sprintf("%s/businesses/%d/users/%d/status", platform, businessA, staffID), token, map[string]interface{}{"is_active": false, "reason": "Left the company"})
	if res := call(t, "GET", appPath(staffID)+"/session", support, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("support as a deactivated member: %d", res.Status)
	}
	if row := sessionRow(t, id); row.EndedBy != auth.EndedByTargetChanged {
		t.Errorf("deactivated member: ended by %q", row.EndedBy)
	}

	// the admin changes their password: their sessions end (the shared test password is put back afterwards, even if
	// this test fails)
	t.Cleanup(func() {
		hash, _ := common.HashPassword(platformPassword)
		config.DB.Exec("UPDATE platform_admins SET password_hash = ?, password_changed_at = NOW() WHERE email = ?", hash, platformEmail)
	})
	id, support = supportSession(t, token, businessA, map[string]interface{}{"reason": readReason})
	res = call(t, "PATCH", platform+"/password", token, map[string]string{"current_password": platformPassword, "new_password": "PlatformPass2027", "confirm_password": "PlatformPass2027"})
	if res.Status != 200 {
		t.Fatalf("platform password: %d %v", res.Status, res.Body)
	}
	if row := sessionRow(t, id); row.EndedBy != auth.EndedByAdminPassword {
		t.Errorf("after password change: ended by %q", row.EndedBy)
	}
	if res := call(t, "GET", a+"/session", support, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("session after admin password change: %d", res.Status)
	}
	token = platformLoginWith(t, "PlatformPass2027")

	// the business is archived: its sessions end
	id, support = supportSession(t, token, businessA, map[string]interface{}{"reason": readReason})
	call(t, "POST", fmt.Sprintf("%s/businesses/%d/archive", platform, businessA), token, map[string]string{"reason": "Closed down"})
	if row := sessionRow(t, id); row.EndedBy != auth.EndedByBusinessBlocked {
		t.Errorf("archived business: ended by %q", row.EndedBy)
	}
	if res := call(t, "GET", a+"/session", support, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("session in an archived business: %d", res.Status)
	}

	// the console lists sessions with their state; the code hash is never sent
	list := call(t, "GET", fmt.Sprintf("%s/impersonations?business_id=%d", platform, businessA), token, nil)
	rows := data(list)["rows"].([]interface{})
	if list.Status != 200 || len(rows) < 4 {
		t.Fatalf("list: %d %v", list.Status, list.Body)
	}
	for _, r := range rows {
		m := r.(map[string]interface{})
		if _, leaked := m["code_hash"]; leaked || m["state"] != "ended" {
			t.Errorf("listed session: %v", m)
		}
	}
	// every session has exactly one end row
	var ids []uint
	config.DB.Raw("SELECT id FROM impersonation_sessions WHERE business_id = ?", businessA).Scan(&ids)
	for _, sid := range ids {
		if n := count(supportActions(t, sid), auth.AuditSupportEnd); n != 1 {
			t.Errorf("session %d has %d end rows", sid, n)
		}
	}
}

func platformLoginWith(t *testing.T, password string) string {
	t.Helper()
	res := call(t, "POST", platform+"/login", "", map[string]string{"email": platformEmail, "password": password})
	if res.Status != 200 {
		t.Fatalf("platform login: %d %v", res.Status, res.Body)
	}
	return data(res)["token"].(string)
}
