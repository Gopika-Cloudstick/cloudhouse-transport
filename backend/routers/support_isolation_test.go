package routers_test

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"testing"
)

// Login-as shows each business its own data: a support session opened from the console into business A sees A's
// records on every list, total and settings screen and nothing of business B, and the same the other way round.
func TestSupportSessionSeesOnlyItsBusiness(t *testing.T) {
	token := platformLogin(t)
	a := newTenant(t, "SUPA", "AED")
	b := newTenant(t, "SUPB", "USD")

	for _, pair := range []struct{ own, other tenant }{{a, b}, {b, a}} {
		own, other := pair.own, pair.other
		_, support := supportSession(t, token, own.ID, map[string]interface{}{"reason": readReason, "target_user_id": own.AdminID})

		// the session is the business's own: its id, currency and the person CloudHouse signed in as
		session := data(call(t, "GET", own.Base+"/session", support, nil))
		business, _ := session["business"].(map[string]interface{})
		if business == nil || uint(business["id"].(float64)) != own.ID || business["currency"] != own.Currency {
			t.Fatalf("support session into %s is for business %v", own.Marker, session["business"])
		}
		if uint(session["id"].(float64)) != own.AdminID || session["impersonation"] == nil {
			t.Errorf("support session into %s signed in as %v (impersonation %v)", own.Marker, session["id"], session["impersonation"])
		}

		// every list, total and settings screen: the other business's records never appear
		for _, c := range readOnly {
			path := strings.NewReplacer("{base}", own.Base, "{a.customer}", own.Customer, "{marker}", other.Marker).Replace(c.path)
			var body interface{}
			if c.method == "POST" {
				body = map[string]interface{}{"numbers": []string{other.Plate}}
			}
			res := call(t, c.method, path, support, body)
			raw, _ := json.Marshal(res.Body)
			// a read-only session refuses every POST, also the vehicle-number check that belongs to creating an invoice
			if c.method == "POST" {
				if res.Status != http.StatusForbidden || !strings.Contains(string(raw), "read-only") {
					t.Errorf("support in %s: %s %s: %d %s, want refused as read-only", own.Marker, c.method, path, res.Status, raw)
				}
				continue
			}
			if res.Status != http.StatusOK {
				t.Errorf("support in %s: %s %s: %d %s", own.Marker, c.method, path, res.Status, raw)
			}
			if strings.Contains(string(raw), other.Marker) || strings.Contains(string(raw), other.BankName) {
				t.Errorf("support in %s: %s %s shows business %s's data: %s", own.Marker, c.method, path, other.Marker, raw)
			}
		}

		// and its own records do appear, so the session is not simply empty
		for _, path := range []string{"/customer?limit=100", "/invoice?limit=100", "/expense?limit=100", "/bank"} {
			raw, _ := json.Marshal(call(t, "GET", own.Base+path, support, nil).Body)
			if !strings.Contains(string(raw), own.Marker) && !strings.Contains(string(raw), own.BankName) {
				t.Errorf("support in %s: %s does not show the business's own records: %s", own.Marker, path, raw)
			}
		}
		if res := call(t, "GET", own.Base+"/invoice/"+own.Invoice, support, nil); res.Status != http.StatusOK || data(res)["notes"] != own.Marker {
			t.Errorf("support in %s reading its own invoice: %d %v", own.Marker, res.Status, res.Body)
		}

		// the other business's records cannot be opened by id, and its user paths are refused
		if res := call(t, "GET", own.Base+"/invoice/"+other.Invoice, support, nil); res.Status != http.StatusNotFound {
			t.Errorf("support in %s opened %s's invoice: %d", own.Marker, other.Marker, res.Status)
		}
		if res := call(t, "GET", own.Base+"/customer/"+other.Customer, support, nil); res.Status != http.StatusNotFound {
			t.Errorf("support in %s opened %s's customer: %d", own.Marker, other.Marker, res.Status)
		}
		otherBase := "/api/v1/users/" + strconv.Itoa(int(other.AdminID))
		if res := call(t, "GET", otherBase+"/customer", support, nil); res.Status != http.StatusForbidden && res.Status != http.StatusUnauthorized {
			t.Errorf("support in %s on %s's user path: %d", own.Marker, other.Marker, res.Status)
		}

		if res := call(t, "POST", own.Base+"/support-session/end", support, nil); res.Status != http.StatusOK {
			t.Errorf("ending the support session in %s: %d %v", own.Marker, res.Status, res.Body)
		}
	}
}
