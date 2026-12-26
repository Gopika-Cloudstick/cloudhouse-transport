package routers_test

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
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

// subscriptionBody is what a business pays: AED 199.00 a month with 7 days' grace, and the reason for the change.
func subscriptionBody(reason string) map[string]interface{} {
	return map[string]interface{}{"price": "199.00", "currency": "AED", "cycle": "monthly", "grace_days": 7, "reason": reason}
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
	// even with a suspended subscription, nothing is limited
	config.DB.Exec(`INSERT INTO business_subscriptions (business_id, status, price, currency, cycle, starts_on, period_end, created_at, updated_at)
		VALUES (?, 'suspended', 10, 'AED', 'monthly', '2026-01-01', '2026-02-01', now(), now())`, tn.ID)

	if res := call(t, "GET", platform+"/businesses/"+strconv.Itoa(int(tn.ID))+"/billing", token, nil); res.Status != 404 {
		t.Errorf("billing API while off: %d", res.Status)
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
		t.Error("billing limited the modules while billing is off")
	}
	if res := call(t, "GET", tn.Base+"/expense", tn.Token, nil); res.Status != 200 {
		t.Errorf("expenses with billing off: %d", res.Status)
	}
	staff := call(t, "POST", tn.Base+"/staff", tn.Token, map[string]interface{}{"name": "Extra", "email": unique("boff"), "phone": "0501234567"})
	if staff.Status != 200 {
		t.Errorf("billing limited the users while billing is off: %d %v", staff.Status, staff.Body)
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

func TestBillingSubscriptions(t *testing.T) {
	billingOn(t)
	token := platformLogin(t)
	if res := call(t, "GET", platform+"/session", token, nil); data(res)["features"].(map[string]interface{})["billing"] != true {
		t.Fatal("console not told that billing is on")
	}

	a := newTenant(t, "BILA", "AED")
	b := newTenant(t, "BILB", "AED")
	aPath := businessPath(a.ID)

	// the subscription's terms are checked on the server
	for name, change := range map[string]map[string]interface{}{
		"bad price": {"price": "1.234"},
		"negative":  {"price": "-1"},
		"currency":  {"currency": "XYZ"},
		"cycle":     {"cycle": "weekly"},
		"grace":     {"grace_days": 91},
		"status":    {"status": "past_due"},
		"no reason": {"reason": ""},
	} {
		body := subscriptionBody("Signed up by phone")
		for key, value := range change {
			body[key] = value
		}
		if res := call(t, "PUT", aPath+"/subscription", token, body); res.Status != 400 {
			t.Errorf("subscription with %s: %d %v", name, res.Status, res.Body)
		}
	}
	if res := call(t, "PUT", aPath+"/subscription", a.Token, subscriptionBody("Signed up")); res.Status != 401 {
		t.Fatalf("a business set up its own subscription: %d", res.Status)
	}
	// the removed plan catalogue does not exist
	if res := call(t, "GET", platform+"/plans", token, nil); res.Status != 404 {
		t.Errorf("plans API: %d", res.Status)
	}
	// started without a plan: the business pays what is entered, for one billing period from today
	start := subscriptionBody("Signed up by phone")
	start["status"] = "trial"
	res := call(t, "PUT", aPath+"/subscription", token, start)
	if res.Status != 200 {
		t.Fatalf("start subscription: %d %v", res.Status, res.Body)
	}
	subscription := data(res)["subscription"].(map[string]interface{})
	wantEnd := time.Now().UTC().AddDate(0, 1, 0).Format("2006-01-02")
	if subscription["status"] != "trial" || !strings.HasPrefix(subscription["period_end"].(string), wantEnd) || fmt.Sprint(subscription["price"]) != "199" ||
		subscription["currency"] != "AED" || subscription["cycle"] != "monthly" {
		t.Fatalf("new subscription: %v", subscription)
	}
	if _, found := subscription["plan_id"]; found {
		t.Errorf("the subscription still names a plan: %v", subscription)
	}

	// a subscription never limits the business's modules or users
	session := sessionOf(t, a)
	if !contains(strings_(session["modules"]), "expenses") {
		t.Errorf("session modules with a subscription: %v", session["modules"])
	}
	info := session["subscription"].(map[string]interface{})
	if _, found := info["plan_name"]; found || info["status"] != "trial" {
		t.Errorf("session subscription: %v", info)
	}
	if res := call(t, "GET", a.Base+"/expense", a.Token, nil); res.Status != 200 {
		t.Errorf("expenses with a subscription: %d", res.Status)
	}
	for i := 0; i < 2; i++ {
		if res := call(t, "POST", a.Base+"/staff", a.Token, map[string]interface{}{"name": "More", "email": unique("more"), "phone": "0501234567"}); res.Status != 200 {
			t.Errorf("user %d with a subscription: %d %v", i+3, res.Status, res.Body)
		}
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
	// renewed: works again
	if res := call(t, "POST", aPath+"/subscription/status", token, map[string]string{"status": "active", "reason": "Paid by transfer", "period_end": time.Now().UTC().AddDate(0, 1, 0).Format("2006-01-02")}); res.Status != 200 {
		t.Fatalf("renew: %d %v", res.Status, res.Body)
	}
	_, a.Token = appLogin(t, adminEmailOf(t, a.AdminID), "adminPass123")
	// a change of terms keeps the status
	change := subscriptionBody("New yearly price agreed")
	change["price"], change["cycle"] = "1999.00", "yearly"
	res = call(t, "PUT", aPath+"/subscription", token, change)
	if res.Status != 200 {
		t.Fatalf("change terms: %d %v", res.Status, res.Body)
	}
	if changed := data(res)["subscription"].(map[string]interface{}); fmt.Sprint(changed["price"]) != "1999" || changed["cycle"] != "yearly" || changed["status"] != "active" {
		t.Errorf("after changing terms: %v", changed)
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
	for _, want := range []string{"assigned", "changed", "status_changed", "automatic"} {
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
	config.DB.Exec(`INSERT INTO business_subscriptions (business_id, status, price, currency, cycle, starts_on, created_at, updated_at)
		VALUES (?, 'cancelled', 10, 'AED', 'monthly', '2026-01-01', now(), now())`, b.ID)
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

// The businesses list shows each business's subscription (price, currency, cycle) and what it still owes on due
// charges.
func TestBillingListRowAndBalance(t *testing.T) {
	billingOn(t)
	token := platformLogin(t)
	a := newTenant(t, "BILD", "AED")
	aPath := businessPath(a.ID)
	code := data(call(t, "GET", aPath, token, nil))["business"].(map[string]interface{})["code"].(string)
	row := func() map[string]interface{} {
		rows := data(call(t, "GET", platform+"/businesses?status=all&search="+code, token, nil))["rows"].([]interface{})
		if len(rows) != 1 {
			t.Fatalf("list rows for %s: %d", code, len(rows))
		}
		return rows[0].(map[string]interface{})
	}
	if r := row(); r["subscribed"] != false || r["subscription_period_end"] != nil {
		t.Errorf("list row before a subscription: %v", r)
	}
	if res := call(t, "PUT", aPath+"/subscription", token, subscriptionBody("Signed up by phone")); res.Status != 200 {
		t.Fatalf("start subscription: %d %v", res.Status, res.Body)
	}
	if r := row(); r["subscribed"] != true || r["subscription_price"].(float64) != 199 || r["subscription_currency"] != "AED" || r["subscription_cycle"] != "monthly" {
		t.Errorf("list row with a subscription: %v", r)
	}
	for _, key := range []string{"plan_name", "plan_price", "plan_currency", "plan_cycle", "plan_period_end"} {
		if _, found := row()[key]; found {
			t.Errorf("the list row still has %s", key)
		}
	}
	balance := func() string {
		r := row()
		return fmt.Sprintf("%v %v", r["balance_currency"], r["balance_due"])
	}

	// balance due: a charge of 150, then 50 received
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
