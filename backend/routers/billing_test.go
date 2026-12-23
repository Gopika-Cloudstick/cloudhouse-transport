package routers_test

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/controllers"
	"cloudhouse-transport/models"
)

// billingOn turns the optional billing pack on for one test.
func billingOn(t *testing.T) {
	t.Helper()
	auth.BillingEnabled = true
	t.Cleanup(func() { auth.BillingEnabled = false })
}

func createPlan(t *testing.T, token string, body map[string]interface{}) uint {
	t.Helper()
	res := call(t, "POST", platform+"/plans", token, body)
	if res.Status != 200 {
		t.Fatalf("create plan: %d %v", res.Status, res.Body)
	}
	return uint(data(res)["id"].(float64))
}

func planBody(name string, modules []string, maxStaff interface{}) map[string]interface{} {
	return map[string]interface{}{"name": name, "price": "199.00", "currency": "AED", "cycle": "monthly", "trial_days": 14, "grace_days": 7,
		"max_staff": maxStaff, "modules": modules}
}

func sessionOf(t *testing.T, tn tenant) map[string]interface{} {
	t.Helper()
	res := call(t, "GET", tn.Base+"/session", tn.Token, nil)
	if res.Status != 200 {
		t.Fatalf("session: %d %v", res.Status, res.Body)
	}
	return data(res)
}

func adminEmailOf(t *testing.T, userID uint) string {
	t.Helper()
	var email string
	config.DB.Raw("SELECT email FROM users WHERE id = ?", userID).Scan(&email)
	return email
}

func TestBillingOffChangesNothing(t *testing.T) {
	auth.BillingEnabled = false
	token := platformLogin(t)
	tn := newTenant(t, "BOFF", "AED")
	// even with a suspended subscription on a plan without expenses and with one user, nothing is limited
	stamp := time.Now().UnixNano()
	var planID uint
	config.DB.Raw(`INSERT INTO plans (name, price, currency, cycle, max_staff, modules, created_at, updated_at)
		VALUES (?, 10, 'AED', 'monthly', 1, '["dashboard"]', now(), now()) RETURNING id`, fmt.Sprintf("Off plan %d", stamp)).Scan(&planID)
	config.DB.Exec(`INSERT INTO business_subscriptions (business_id, plan_id, status, price, currency, cycle, starts_on, period_end, created_at, updated_at)
		VALUES (?, ?, 'suspended', 10, 'AED', 'monthly', '2026-01-01', '2026-02-01', now(), now())`, tn.ID, planID)

	for _, path := range []string{"/plans", "/businesses/" + strconv.Itoa(int(tn.ID)) + "/billing"} {
		if res := call(t, "GET", platform+path, token, nil); res.Status != 404 {
			t.Errorf("billing API %s while off: %d", path, res.Status)
		}
	}
	if res := call(t, "GET", platform+"/session", token, nil); data(res)["features"].(map[string]interface{})["billing"] != false {
		t.Errorf("console told billing is on: %v", data(res)["features"])
	}
	if res, _ := appLogin(t, adminEmailOf(t, tn.AdminID), "adminPass123"); res.Status != 200 {
		t.Fatalf("login with billing off: %d %v", res.Status, res.Body)
	}
	session := sessionOf(t, tn)
	if _, sent := session["subscription"]; sent {
		t.Error("the app was sent a subscription while billing is off")
	}
	if !contains(strings_(session["modules"]), "expenses") {
		t.Error("a plan limited the modules while billing is off")
	}
	if res := call(t, "GET", tn.Base+"/expense", tn.Token, nil); res.Status != 200 {
		t.Errorf("expenses with billing off: %d", res.Status)
	}
	staff := call(t, "POST", tn.Base+"/staff", tn.Token, map[string]interface{}{"name": "Extra", "email": unique("boff"), "phone": "0501234567"})
	if staff.Status != 200 {
		t.Errorf("a plan's user limit applied while billing is off: %d %v", staff.Status, staff.Body)
	}
	// and the background task leaves subscriptions alone
	config.DB.Exec("UPDATE business_subscriptions SET status = 'active', period_end = '2026-01-15' WHERE business_id = ?", tn.ID)
	controllers.RunMaintenance(time.Now().UTC())
	var status string
	config.DB.Raw("SELECT status FROM business_subscriptions WHERE business_id = ?", tn.ID).Scan(&status)
	if status != "active" {
		t.Errorf("billing status changed while billing is off: %s", status)
	}
}

func TestBillingPlansAndSubscriptions(t *testing.T) {
	billingOn(t)
	token := platformLogin(t)
	stamp := time.Now().UnixNano()

	// plans: checked on the server
	for name, body := range map[string]map[string]interface{}{
		"bad price":      {"name": "X plan", "price": "1.234", "currency": "AED", "cycle": "monthly", "modules": []string{}},
		"negative":       {"name": "X plan", "price": "-1", "currency": "AED", "cycle": "monthly", "modules": []string{}},
		"currency":       {"name": "X plan", "price": "10", "currency": "XYZ", "cycle": "monthly", "modules": []string{}},
		"cycle":          {"name": "X plan", "price": "10", "currency": "AED", "cycle": "weekly", "modules": []string{}},
		"user limit":     {"name": "X plan", "price": "10", "currency": "AED", "cycle": "monthly", "max_staff": 0, "modules": []string{}},
		"dependency":     {"name": "X plan", "price": "10", "currency": "AED", "cycle": "monthly", "modules": []string{"invoices"}},
		"unknown":        {"name": "X plan", "price": "10", "currency": "AED", "cycle": "monthly", "modules": []string{"teleport"}},
		"name too short": {"name": "X", "price": "10", "currency": "AED", "cycle": "monthly", "modules": []string{}},
	} {
		if res := call(t, "POST", platform+"/plans", token, body); res.Status != 400 {
			t.Errorf("plan with %s: %d %v", name, res.Status, res.Body)
		}
	}
	basicName := fmt.Sprintf("Basic %d", stamp)
	basic := createPlan(t, token, planBody(basicName, []string{"customers", "invoices", "staff"}, 2))
	if res := call(t, "POST", platform+"/plans", token, planBody(strings.ToUpper(basicName), nil, nil)); res.Status != 409 {
		t.Errorf("duplicate plan name: %d", res.Status)
	}
	full := createPlan(t, token, planBody(fmt.Sprintf("Full %d", stamp), []string{"customers", "invoices", "expenses", "staff"}, nil))
	if res := call(t, "GET", platform+"/session", token, nil); data(res)["features"].(map[string]interface{})["billing"] != true {
		t.Fatal("console not told that billing is on")
	}

	a := newTenant(t, "BILA", "AED")
	b := newTenant(t, "BILB", "AED")
	aPath := businessPath(a.ID)
	if res := call(t, "PUT", aPath+"/subscription", token, map[string]interface{}{"plan_id": basic}); res.Status != 400 {
		t.Fatalf("assign without a reason: %d", res.Status)
	}
	if res := call(t, "PUT", aPath+"/subscription", a.Token, map[string]interface{}{"plan_id": basic, "reason": "Signed up"}); res.Status != 401 {
		t.Fatalf("a business assigned its own plan: %d", res.Status)
	}
	res := call(t, "PUT", aPath+"/subscription", token, map[string]interface{}{"plan_id": basic, "reason": "Signed up for Basic"})
	if res.Status != 200 {
		t.Fatalf("assign: %d %v", res.Status, res.Body)
	}
	subscription := data(res)["subscription"].(map[string]interface{})
	wantEnd := time.Now().UTC().AddDate(0, 0, 14).Format("2006-01-02")
	if subscription["status"] != "trial" || !strings.HasPrefix(subscription["period_end"].(string), wantEnd) || fmt.Sprint(subscription["price"]) != "199" {
		t.Fatalf("new subscription: %v", subscription)
	}

	// the plan limits modules on the server, without touching the business's own choice or its data
	expensesBefore := countRows(t, "expenses", a.ID)
	if res := call(t, "GET", a.Base+"/expense", a.Token, nil); res.Status != 403 {
		t.Errorf("expenses outside the plan: %d", res.Status)
	}
	session := sessionOf(t, a)
	if contains(strings_(session["modules"]), "expenses") || !contains(strings_(session["modules"]), "invoices") {
		t.Errorf("session modules on Basic: %v", session["modules"])
	}
	info := session["subscription"].(map[string]interface{})
	if info["status"] != "trial" || info["plan_name"] != basicName {
		t.Errorf("session subscription: %v", info)
	}
	modulesRes := call(t, "GET", aPath+"/modules", token, nil)
	for _, row := range modulesRes.Body["data"].([]interface{}) {
		if m := row.(map[string]interface{}); m["key"] == "expenses" && m["enabled"] != true {
			t.Error("the plan changed the business's own module choice")
		}
	}
	if countRows(t, "expenses", a.ID) != expensesBefore {
		t.Error("the plan removed data")
	}
	if res := call(t, "GET", b.Base+"/expense", b.Token, nil); res.Status != 200 {
		t.Errorf("another business without a plan was limited: %d", res.Status)
	}

	// the user limit (admin + staff = 2): no third active user, from the app or the console
	if res := call(t, "POST", a.Base+"/staff", a.Token, map[string]interface{}{"name": "Third", "email": unique("third"), "phone": "0501234567"}); res.Status != 409 ||
		!strings.Contains(fmt.Sprint(res.Body["error"]), "allows up to 2 active users") {
		t.Errorf("third user from the app: %d %v", res.Status, res.Body)
	}
	if res := call(t, "POST", aPath+"/users", token, map[string]interface{}{"name": "Third", "email": unique("third"), "phone": "0501234567", "role": "mechanic"}); res.Status != 409 {
		t.Errorf("third user from the console: %d %v", res.Status, res.Body)
	}
	staffID, _ := strconv.Atoi(a.Staff)
	if res := call(t, "PATCH", fmt.Sprintf("%s/users/%d/status", aPath, staffID), token, map[string]interface{}{"is_active": false, "reason": "Left the company"}); res.Status != 200 {
		t.Fatalf("deactivate: %d %v", res.Status, res.Body)
	}
	if res := call(t, "POST", a.Base+"/staff", a.Token, map[string]interface{}{"name": "Replacement", "email": unique("repl"), "phone": "0501234567"}); res.Status != 200 {
		t.Fatalf("replacement within the limit: %d %v", res.Status, res.Body)
	}
	if res := call(t, "PATCH", fmt.Sprintf("%s/users/%d/status", aPath, staffID), token, map[string]interface{}{"is_active": true, "reason": "Came back"}); res.Status != 409 {
		t.Errorf("reactivating over the limit: %d", res.Status)
	}

	// statuses: past due still works (with the status in the session), suspended and cancelled block
	setStatus := func(status string) result {
		return call(t, "POST", aPath+"/subscription/status", token, map[string]string{"status": status, "reason": "Billing follow-up"})
	}
	if res := setStatus("paused"); res.Status != 400 {
		t.Errorf("unknown status: %d", res.Status)
	}
	if res := setStatus("past_due"); res.Status != 200 {
		t.Fatalf("past due: %d %v", res.Status, res.Body)
	}
	if login, _ := appLogin(t, adminEmailOf(t, a.AdminID), "adminPass123"); login.Status != 200 {
		t.Fatalf("login while past due: %d", login.Status)
	}
	if sessionOf(t, a)["subscription"].(map[string]interface{})["status"] != "past_due" {
		t.Error("the app is not told the subscription is past due")
	}
	for _, status := range []string{"suspended", "cancelled"} {
		if res := setStatus(status); res.Status != 200 {
			t.Fatalf("%s: %d", status, res.Status)
		}
		login, _ := appLogin(t, adminEmailOf(t, a.AdminID), "adminPass123")
		if login.Status != 403 || !strings.Contains(fmt.Sprint(login.Body["error"]), "subscription") {
			t.Errorf("login while %s: %d %v", status, login.Status, login.Body)
		}
		if res := call(t, "GET", a.Base+"/customer", a.Token, nil); res.Status != 401 {
			t.Errorf("open session while %s: %d", status, res.Status)
		}
		if res := loginAs(t, token, a.ID, map[string]interface{}{"reason": readReason}); res.Status != 409 {
			t.Errorf("login-as while %s: %d", status, res.Status)
		}
		if res := call(t, "GET", b.Base+"/customer", b.Token, nil); res.Status != 200 {
			t.Errorf("another business was blocked: %d", res.Status)
		}
	}
	// the business's own status is separate: the business is still active
	var businessStatus string
	config.DB.Raw("SELECT status FROM businesses WHERE id = ?", a.ID).Scan(&businessStatus)
	if businessStatus != "active" {
		t.Errorf("billing changed the business status: %s", businessStatus)
	}
	// renewed: works again, and on the full plan every module is back
	if res := call(t, "POST", aPath+"/subscription/status", token, map[string]string{"status": "active", "reason": "Paid by transfer", "period_end": time.Now().UTC().AddDate(0, 1, 0).Format("2006-01-02")}); res.Status != 200 {
		t.Fatalf("renew: %d %v", res.Status, res.Body)
	}
	_, a.Token = appLogin(t, adminEmailOf(t, a.AdminID), "adminPass123")
	if res := call(t, "PUT", aPath+"/subscription", token, map[string]interface{}{"plan_id": full, "reason": "Upgraded to Full"}); res.Status != 200 {
		t.Fatalf("change plan: %d %v", res.Status, res.Body)
	}
	if res := call(t, "GET", a.Base+"/expense", a.Token, nil); res.Status != 200 {
		t.Errorf("expenses after upgrading: %d", res.Status)
	}

	// automatic: the period ends → past due; past the grace period → suspended
	if err := config.DB.Exec("UPDATE business_subscriptions SET starts_on = ?, period_end = ? WHERE business_id = ?",
		time.Now().UTC().AddDate(0, -1, -1).Format("2006-01-02"), time.Now().UTC().AddDate(0, 0, -1).Format("2006-01-02"), a.ID).Error; err != nil {
		t.Fatalf("move the period back: %v", err)
	}
	controllers.RunMaintenance(time.Now().UTC())
	var sub models.BusinessSubscription
	config.DB.Where("business_id = ?", a.ID).First(&sub)
	if sub.Status != models.SubscriptionPastDue {
		t.Fatalf("after the period ended: %s", sub.Status)
	}
	controllers.RunMaintenance(time.Now().UTC().AddDate(0, 0, 3))
	config.DB.Where("business_id = ?", a.ID).First(&sub)
	if sub.Status != models.SubscriptionPastDue {
		t.Fatalf("suspended within the grace period: %s", sub.Status)
	}
	controllers.RunMaintenance(time.Now().UTC().AddDate(0, 0, 8))
	config.DB.Where("business_id = ?", a.ID).First(&sub)
	if sub.Status != models.SubscriptionSuspended {
		t.Fatalf("after the grace period: %s", sub.Status)
	}
	// reactivating on the lapsed period is refused (the worker would suspend it again at once); with a new period
	// it holds through the next worker run
	if res := setStatus("active"); res.Status != 400 {
		t.Errorf("reactivated on a lapsed period: %d %v", res.Status, res.Body)
	}
	if res := call(t, "POST", aPath+"/subscription/status", token, map[string]string{"status": "active", "reason": "Paid after suspension",
		"period_end": time.Now().UTC().AddDate(0, 1, 0).Format("2006-01-02")}); res.Status != 200 {
		t.Fatalf("reactivate with a new period: %d %v", res.Status, res.Body)
	}
	controllers.RunMaintenance(time.Now().UTC())
	config.DB.Where("business_id = ?", a.ID).First(&sub)
	if sub.Status != models.SubscriptionActive {
		t.Errorf("the worker undid the reactivation: %s", sub.Status)
	}
	overview := data(call(t, "GET", aPath+"/billing", token, nil))
	var events []string
	for _, row := range overview["history"].([]interface{}) {
		events = append(events, row.(map[string]interface{})["event"].(string))
	}
	for _, want := range []string{"assigned", "plan_changed", "status_changed", "automatic"} {
		if !contains(events, want) {
			t.Errorf("history is missing %s: %v", want, events)
		}
	}
	actions := auditActions(t, a.ID)
	for _, want := range []string{"billing.subscription_assign", "billing.subscription_status", "billing.subscription_automatic"} {
		if !contains(actions, want) {
			t.Errorf("audit is missing %s", want)
		}
	}

	// charges and payments: recorded by hand, checked, kept to the business
	chargePath := aPath + "/charges"
	if res := call(t, "POST", chargePath, token, map[string]string{"description": "March", "amount": "0", "due_on": "2026-03-01"}); res.Status != 400 {
		t.Errorf("charge of 0: %d", res.Status)
	}
	res = call(t, "POST", chargePath, token, map[string]string{"description": "Monthly fee March", "amount": "199.00", "due_on": "2026-03-01"})
	if res.Status != 200 {
		t.Fatalf("charge: %d %v", res.Status, res.Body)
	}
	charges := data(res)["charges"].([]interface{})
	chargeID := int(charges[0].(map[string]interface{})["id"].(float64))
	pay := func(path, amount string) result {
		return call(t, "POST", path, token, map[string]string{"amount": amount, "paid_on": time.Now().UTC().Format("2006-01-02"), "mode": "bank_transfer", "reference": "TRX-1"})
	}
	paymentPath := fmt.Sprintf("%s/%d/payments", chargePath, chargeID)
	if res := pay(paymentPath, "250"); res.Status != 409 {
		t.Errorf("payment over the amount due: %d %v", res.Status, res.Body)
	}
	if res := call(t, "POST", paymentPath, token, map[string]string{"amount": "10", "paid_on": "2026-03-01", "mode": "card"}); res.Status != 400 {
		t.Errorf("payment by an unsupported means: %d", res.Status)
	}
	if res := pay(fmt.Sprintf("%s/charges/%d/payments", businessPath(b.ID), chargeID), "99"); res.Status != 404 {
		t.Errorf("payment to another business's charge: %d", res.Status)
	}
	if res := pay(paymentPath, "99"); res.Status != 200 {
		t.Fatalf("part payment: %d %v", res.Status, res.Body)
	}
	res = pay(paymentPath, "100")
	if res.Status != 200 {
		t.Fatalf("final payment: %d %v", res.Status, res.Body)
	}
	paid := data(res)["charges"].([]interface{})[0].(map[string]interface{})
	if paid["status"] != "paid" || fmt.Sprint(paid["paid_amount"]) != "199" {
		t.Errorf("charge after full payment: %v", paid)
	}
	if res := call(t, "POST", fmt.Sprintf("%s/%d/cancel", chargePath, chargeID), token, map[string]string{"reason": "Mistake"}); res.Status != 409 {
		t.Errorf("cancel a paid charge: %d", res.Status)
	}
	if !contains(auditActions(t, a.ID), "billing.payment_record") {
		t.Error("payments are not audited")
	}

	// a purge takes the billing rows with the business
	var counts map[string]int64
	counts = deleteBusinessNow(t, token, a.ID)
	for table, want := range map[string]int64{"business_subscriptions": 1, "business_charges": 1, "business_payments": 2} {
		if counts[table] != want {
			t.Errorf("purge removed %d %s, want %d", counts[table], table, want)
		}
	}

	// switching the pack off lifts every billing limit at once
	auth.BillingEnabled = false
	config.DB.Exec(`INSERT INTO business_subscriptions (business_id, plan_id, status, price, currency, cycle, starts_on, created_at, updated_at)
		VALUES (?, ?, 'cancelled', 10, 'AED', 'monthly', '2026-01-01', now(), now())`, b.ID, basic)
	if login, _ := appLogin(t, adminEmailOf(t, b.AdminID), "adminPass123"); login.Status != 200 {
		t.Errorf("login with billing switched off: %d", login.Status)
	}
	auth.BillingEnabled = true
	if login, _ := appLogin(t, adminEmailOf(t, b.AdminID), "adminPass123"); login.Status != 403 {
		t.Errorf("login with a cancelled subscription and billing on: %d", login.Status)
	}
}

// deleteBusinessNow takes a business through archive, export, deletion and the worker, and returns the purge counts.
func deleteBusinessNow(t *testing.T, token string, businessID uint) map[string]int64 {
	t.Helper()
	useExportDir(t)
	var code string
	config.DB.Raw("SELECT code FROM businesses WHERE id = ?", businessID).Scan(&code)
	if res := call(t, "POST", businessPath(businessID)+"/archive", token, map[string]string{"reason": "Closing the account"}); res.Status != 200 {
		t.Fatalf("archive: %d %v", res.Status, res.Body)
	}
	export := exportOf(t, token, businessID)
	res := call(t, "POST", businessPath(businessID)+"/deletion", token, map[string]string{"reason": "Business closed", "password": platformPassword, "confirm_code": code})
	if res.Status != 200 {
		t.Fatalf("request deletion: %d %v", res.Status, res.Body)
	}
	deletionID := uint(data(res)["id"].(float64))
	config.DB.Exec(`UPDATE business_deletions SET requested_at = requested_at - INTERVAL '31 days', purge_after = purge_after - INTERVAL '31 days' WHERE id = ?`, deletionID)
	fetch(t, "GET", downloadPath(export.ID), token)
	if res := call(t, "POST", businessPath(businessID)+"/deletion/confirm", token, map[string]string{"password": platformPassword, "confirm_code": code}); res.Status != 202 {
		t.Fatalf("confirm: %d %v", res.Status, res.Body)
	}
	controllers.RunMaintenance(time.Now().UTC())
	var deletion models.BusinessDeletion
	config.DB.First(&deletion, deletionID)
	if deletion.Status != models.DeletionCompleted || deletion.Counts == nil {
		t.Fatalf("deletion: %+v", deletion)
	}
	counts := map[string]int64{}
	json.Unmarshal([]byte(*deletion.Counts), &counts)
	return counts
}

// TestBillingUserLimitConcurrent adds users at the same moment: the plan's limit holds, because the check and the
// insert are serialised per business.
func TestBillingUserLimitConcurrent(t *testing.T) {
	billingOn(t)
	token := platformLogin(t)
	// admin + staff are active already, so a limit of 3 leaves one place
	plan := createPlan(t, token, planBody(fmt.Sprintf("Race %d", time.Now().UnixNano()), []string{"customers", "staff"}, 3))
	a := newTenant(t, "BILR", "AED")
	if res := call(t, "PUT", businessPath(a.ID)+"/subscription", token, map[string]interface{}{"plan_id": plan, "reason": "Limit race test"}); res.Status != 200 {
		t.Fatalf("assign: %d %v", res.Status, res.Body)
	}
	const tries = 20
	statuses := make([]int, tries)
	var wg sync.WaitGroup
	for i := 0; i < tries; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			res := call(t, "POST", a.Base+"/staff", a.Token, map[string]interface{}{"name": "Racer", "email": unique(fmt.Sprintf("racer%d", i)), "phone": "0501234567"})
			statuses[i] = res.Status
		}(i)
	}
	wg.Wait()
	t.Logf("statuses: %v", statuses)
	created := 0
	for _, status := range statuses {
		switch status {
		case 200:
			created++
		case 409:
		default:
			t.Errorf("unexpected status: %v", statuses)
		}
	}
	var active int64
	config.DB.Table("business_memberships").Where("business_id = ? AND is_active = true", a.ID).Count(&active)
	if created != 1 || active != 3 {
		t.Errorf("concurrent adds went over the limit: %d created, %d active (statuses %v)", created, active, statuses)
	}
}

// The plans list counts the businesses on each plan; only a plan nobody is on can be deleted, with a reason. The
// businesses list shows what each business still owes on due charges.
func TestBillingPlanDeleteAndBalance(t *testing.T) {
	billingOn(t)
	token := platformLogin(t)
	stamp := time.Now().UnixNano()
	used := createPlan(t, token, planBody(fmt.Sprintf("Used %d", stamp), []string{"customers"}, nil))
	unused := createPlan(t, token, planBody(fmt.Sprintf("Unused %d", stamp), []string{"customers"}, nil))
	a := newTenant(t, "BILD", "AED")
	aPath := businessPath(a.ID)
	if res := call(t, "PUT", aPath+"/subscription", token, map[string]interface{}{"plan_id": used, "reason": "Signed up for the plan"}); res.Status != 200 {
		t.Fatalf("assign: %d %v", res.Status, res.Body)
	}

	businessesOn := func(id uint) (float64, bool) {
		for _, row := range call(t, "GET", platform+"/plans", token, nil).Body["data"].([]interface{}) {
			if plan := row.(map[string]interface{}); uint(plan["id"].(float64)) == id {
				return plan["businesses"].(float64), true
			}
		}
		return 0, false
	}
	if n, _ := businessesOn(used); n != 1 {
		t.Errorf("businesses on the used plan: %v", n)
	}
	if n, found := businessesOn(unused); !found || n != 0 {
		t.Errorf("businesses on the unused plan: %v %v", n, found)
	}
	if res := call(t, "DELETE", fmt.Sprintf("%s/plans/%d", platform, used), token, map[string]string{"reason": "Clearing old plans"}); res.Status != 409 {
		t.Errorf("deleted a plan a business is on: %d", res.Status)
	}
	if res := call(t, "DELETE", fmt.Sprintf("%s/plans/%d", platform, unused), token, map[string]string{"reason": ""}); res.Status != 400 {
		t.Errorf("deleted a plan without a reason: %d", res.Status)
	}
	if res := call(t, "DELETE", fmt.Sprintf("%s/plans/%d", platform, unused), token, map[string]string{"reason": "Never sold"}); res.Status != 200 {
		t.Fatalf("delete unused plan: %d %v", res.Status, res.Body)
	}
	if _, found := businessesOn(unused); found {
		t.Error("the deleted plan is still listed")
	}
	if res := call(t, "DELETE", fmt.Sprintf("%s/plans/%d", platform, unused), "", map[string]string{"reason": "Never sold"}); res.Status != 401 {
		t.Errorf("delete without a console sign-in: %d", res.Status)
	}

	// balance due: a charge of 150, then 50 received
	code := data(call(t, "GET", aPath, token, nil))["business"].(map[string]interface{})["code"].(string)
	balance := func() string {
		rows := data(call(t, "GET", platform+"/businesses?status=all&search="+code, token, nil))["rows"].([]interface{})
		if len(rows) != 1 {
			t.Fatalf("list rows for %s: %d", code, len(rows))
		}
		row := rows[0].(map[string]interface{})
		return fmt.Sprintf("%v %v", row["balance_currency"], row["balance_due"])
	}
	if got := balance(); got != " 0" {
		t.Errorf("balance before any charge: %q", got)
	}
	res := call(t, "POST", aPath+"/charges", token, map[string]string{"description": "Monthly fee", "amount": "150.00", "due_on": "2026-03-01"})
	if res.Status != 200 {
		t.Fatalf("charge: %d %v", res.Status, res.Body)
	}
	chargeID := int(data(res)["charges"].([]interface{})[0].(map[string]interface{})["id"].(float64))
	if res := call(t, "POST", fmt.Sprintf("%s/charges/%d/payments", aPath, chargeID), token,
		map[string]string{"amount": "50", "paid_on": time.Now().UTC().Format("2006-01-02"), "mode": "cash"}); res.Status != 200 {
		t.Fatalf("payment: %d %v", res.Status, res.Body)
	}
	if got := balance(); got != "AED 100" {
		t.Errorf("balance after 150 charged and 50 received: %q", got)
	}
}
