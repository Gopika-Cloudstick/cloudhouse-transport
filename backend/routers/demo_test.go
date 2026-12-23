package routers_test

import (
	"fmt"
	"net/http"
	"strconv"
	"testing"
	"time"

	"cloudhouse-transport/config"
)

// Production / Demo businesses: a demo runs for its days, its users are blocked once it ends, and the console extends
// it or converts it to production, each with a reason in the audit log.
func TestDemoBusinesses(t *testing.T) {
	token := platformLogin(t)

	if res := call(t, "POST", platform+"/businesses", token, map[string]interface{}{"name": "Bad demo", "demo_days": 0,
		"country": "AE", "currency": "AED", "timezone": "Asia/Dubai", "staff": map[string]string{"name": "O", "email": unique("bad")}}); res.Status != http.StatusBadRequest {
		t.Errorf("demo of 0 days: %d %v", res.Status, res.Body)
	}

	businessID, adminID, email, password := provision(t, token, map[string]interface{}{"demo_days": 3})
	path := platform + "/businesses/" + strconv.Itoa(int(businessID))
	business := data(call(t, "GET", path, token, nil))["business"].(map[string]interface{})
	if business["access_mode"] != "demo" {
		t.Fatalf("created as %v", business["access_mode"])
	}
	ends, _ := time.Parse(time.RFC3339Nano, business["demo_expires_at"].(string))
	if left := time.Until(ends); left < 71*time.Hour || left > 73*time.Hour {
		t.Errorf("a 3-day demo ends in %v", left)
	}

	// the demo tab lists it, and both tabs are counted
	list := data(call(t, "GET", platform+"/businesses?mode=demo&status=all&limit=100&search="+business["code"].(string), token, nil))
	if list["total"].(float64) != 1 {
		t.Errorf("demo tab: %v", list)
	}
	if counts, ok := list["counts"].(map[string]interface{}); !ok || counts["demo"].(float64) != 1 || counts["production"].(float64) != 0 {
		t.Errorf("counts: %v", list["counts"])
	}
	if res := call(t, "GET", platform+"/businesses?mode=trial", token, nil); res.Status != http.StatusBadRequest {
		t.Errorf("unknown mode: %d", res.Status)
	}

	// running: its users sign in and work
	res, appToken := appLogin(t, email, password)
	if res.Status != 200 {
		t.Fatalf("running demo sign-in: %d %v", res.Status, res.Body)
	}
	session := "/api/v1/users/" + strconv.Itoa(int(adminID)) + "/session"
	if res := call(t, "GET", session, appToken, nil); res.Status != 200 {
		t.Fatalf("running demo session: %d %v", res.Status, res.Body)
	}

	// ended: the open session and a new sign-in are both refused, and nothing is deleted
	config.DB.Exec("UPDATE businesses SET demo_expires_at = now() at time zone 'utc' - interval '1 hour' WHERE id = ?", businessID)
	if res := call(t, "GET", session, appToken, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("ended demo: open session %d", res.Status)
	}
	if res, _ := appLogin(t, email, password); res.Status != http.StatusForbidden || fmt.Sprint(res.Body["error"]) != "This demo account has ended. Please contact CloudHouse to continue." {
		t.Errorf("ended demo: sign-in %d %v", res.Status, res.Body)
	}
	// the console still opens it
	if res := call(t, "GET", path, token, nil); res.Status != 200 {
		t.Errorf("console on an ended demo: %d", res.Status)
	}

	// extend: a reason is needed; days count from today because the demo already ended
	if res := call(t, "POST", path+"/demo", token, map[string]interface{}{"action": "extend", "days": 5, "reason": ""}); res.Status != http.StatusBadRequest {
		t.Errorf("extend without a reason: %d", res.Status)
	}
	if res := call(t, "POST", path+"/demo", token, map[string]interface{}{"action": "extend", "days": 400, "reason": "Customer asked"}); res.Status != http.StatusBadRequest {
		t.Errorf("extend by 400 days: %d", res.Status)
	}
	extended := call(t, "POST", path+"/demo", token, map[string]interface{}{"action": "extend", "days": 5, "reason": "Customer asked for more time"})
	if extended.Status != 200 {
		t.Fatalf("extend: %d %v", extended.Status, extended.Body)
	}
	ends, _ = time.Parse(time.RFC3339Nano, data(extended)["demo_expires_at"].(string))
	if left := time.Until(ends); left < 119*time.Hour || left > 121*time.Hour {
		t.Errorf("extended by 5 days from today, ends in %v", left)
	}
	if res, _ := appLogin(t, email, password); res.Status != 200 {
		t.Errorf("extended demo: sign-in %d %v", res.Status, res.Body)
	}

	// convert: the code must be free; then it is production with no end date, under its new name and code
	otherID, _, _, _ := provision(t, token, nil)
	other := data(call(t, "GET", platform+"/businesses/"+strconv.Itoa(int(otherID)), token, nil))["business"].(map[string]interface{})
	if res := call(t, "POST", path+"/demo", token, map[string]interface{}{"action": "convert", "code": other["code"], "reason": "Signed the contract"}); res.Status != http.StatusConflict {
		t.Errorf("convert to a taken code: %d %v", res.Status, res.Body)
	}
	newCode := fmt.Sprintf("gulf-%d", time.Now().UnixNano())
	converted := call(t, "POST", path+"/demo", token, map[string]interface{}{"action": "convert", "name": "Gulf Haulage LLC", "code": newCode, "reason": "Signed the contract"})
	if converted.Status != 200 {
		t.Fatalf("convert: %d %v", converted.Status, converted.Body)
	}
	if b := data(converted); b["access_mode"] != "production" || b["demo_expires_at"] != nil || b["code"] != newCode || b["name"] != "Gulf Haulage LLC" {
		t.Errorf("converted: %v", b)
	}
	if res := call(t, "POST", path+"/demo", token, map[string]interface{}{"action": "extend", "days": 5, "reason": "Not a demo any more"}); res.Status != http.StatusConflict {
		t.Errorf("extend a production business: %d", res.Status)
	}
	if res, _ := appLogin(t, email, password); res.Status != 200 {
		t.Errorf("converted: sign-in %d", res.Status)
	}
	actions := auditActions(t, businessID)
	if !contains(actions, "business.demo_extend") || !contains(actions, "business.demo_convert") {
		t.Errorf("audit: %v", actions)
	}
	var reason string
	config.DB.Raw("SELECT reason FROM platform_audit_log WHERE business_id = ? AND action = 'business.demo_convert'", businessID).Scan(&reason)
	if reason != "Signed the contract" {
		t.Errorf("convert reason: %q", reason)
	}
}

// "Demo period": the default days of a new demo, between 1 and 365, saved with a reason.
func TestDemoSettings(t *testing.T) {
	token := platformLogin(t)
	before := data(call(t, "GET", platform+"/demo-settings", token, nil))["default_days"].(float64)
	defer call(t, "PUT", platform+"/demo-settings", token, map[string]interface{}{"default_days": before, "reason": "Put back after the test"})

	if res := call(t, "PUT", platform+"/demo-settings", token, map[string]interface{}{"default_days": 0, "reason": "Too short"}); res.Status != http.StatusBadRequest {
		t.Errorf("0 days: %d", res.Status)
	}
	if res := call(t, "PUT", platform+"/demo-settings", token, map[string]interface{}{"default_days": 14, "reason": ""}); res.Status != http.StatusBadRequest {
		t.Errorf("no reason: %d", res.Status)
	}
	if res := call(t, "PUT", platform+"/demo-settings", token, map[string]interface{}{"default_days": 14, "reason": "Two-week trials"}); res.Status != 200 {
		t.Fatalf("save: %d %v", res.Status, res.Body)
	}
	if got := data(call(t, "GET", platform+"/demo-settings", token, nil))["default_days"].(float64); got != 14 {
		t.Errorf("saved 14, read %v", got)
	}
	if res := call(t, "GET", platform+"/demo-settings", "", nil); res.Status != http.StatusUnauthorized {
		t.Errorf("without a console sign-in: %d", res.Status)
	}

	// the audit log's action filter lists what has been recorded, the change just made included
	res := call(t, "GET", platform+"/audit-log/actions", token, nil)
	actions, _ := res.Body["data"].([]interface{})
	found := false
	for _, action := range actions {
		found = found || action == "platform.demo_settings"
	}
	if res.Status != 200 || !found {
		t.Errorf("audit actions: %d %v", res.Status, res.Body)
	}
	if res := call(t, "GET", platform+"/audit-log/actions", "", nil); res.Status != http.StatusUnauthorized {
		t.Errorf("audit actions without a console sign-in: %d", res.Status)
	}
}
