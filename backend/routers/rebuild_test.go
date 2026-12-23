package routers_test

import (
	"net/http"
	"strconv"
	"testing"

	"cloudhouse-transport/config"
)

// Rebuild: each business's invoice paid amounts and statuses are re-derived from its own payments; drifted figures are
// mended, right ones are left alone, other businesses are not touched, and the run is audited.
func TestRebuildBusiness(t *testing.T) {
	token := platformLogin(t)
	a := newTenant(t, "RBa", "AED")
	b := newTenant(t, "RBb", "AED")

	// both invoices: 105.00 total, 40.00 paid → partial. Break a's figures, and b's the same way.
	for _, tn := range []tenant{a, b} {
		config.DB.Exec("UPDATE invoices SET paid_amount = 0, status = 'paid' WHERE id = ? AND business_id = ?", tn.Invoice, tn.ID)
	}

	targets := call(t, "GET", platform+"/rebuild-targets", token, nil)
	if targets.Status != 200 {
		t.Fatalf("targets: %d %v", targets.Status, targets.Body)
	}
	listed := false
	for _, row := range targets.Body["data"].([]interface{}) {
		if row.(map[string]interface{})["id"].(float64) == float64(a.ID) {
			listed = true
		}
	}
	if !listed {
		t.Error("rebuild targets leave out a business")
	}

	path := platform + "/businesses/" + strconv.Itoa(int(a.ID)) + "/rebuild"
	if res := call(t, "POST", path, "", map[string]string{}); res.Status != http.StatusUnauthorized {
		t.Errorf("without a console token: %d", res.Status)
	}
	if res := call(t, "POST", platform+"/businesses/999999999/rebuild", token, map[string]string{}); res.Status != http.StatusNotFound {
		t.Errorf("unknown business: %d", res.Status)
	}
	res := call(t, "POST", path, token, map[string]string{"reason": "Figures drifted"})
	if res.Status != 200 {
		t.Fatalf("rebuild: %d %v", res.Status, res.Body)
	}
	got := data(res)
	if got["invoices"].(float64) != 1 || got["payments"].(float64) != 1 || got["fixed"].(float64) != 1 {
		t.Errorf("result: %v", got)
	}

	figures := func(tn tenant) (string, string) {
		var row struct {
			Paid   string
			Status string
		}
		config.DB.Raw("SELECT paid_amount::text AS paid, status FROM invoices WHERE id = ? AND business_id = ?", tn.Invoice, tn.ID).Scan(&row)
		return row.Paid, row.Status
	}
	if paid, status := figures(a); paid != "40.00" || status != "partial" {
		t.Errorf("a after rebuild: %s %s", paid, status)
	}
	if paid, status := figures(b); paid != "0.00" || status != "paid" {
		t.Errorf("b was touched by a's rebuild: %s %s", paid, status)
	}

	// a second run finds nothing to mend; a cancelled invoice keeps its status
	if got := data(call(t, "POST", path, token, map[string]string{})); got["fixed"].(float64) != 0 {
		t.Errorf("second run: %v", got)
	}
	config.DB.Exec("UPDATE invoices SET status = 'cancelled', paid_amount = 0 WHERE id = ? AND business_id = ?", a.Invoice, a.ID)
	data(call(t, "POST", path, token, map[string]string{}))
	if paid, status := figures(a); paid != "40.00" || status != "cancelled" {
		t.Errorf("cancelled invoice: %s %s", paid, status)
	}

	var logged int64
	config.DB.Raw("SELECT count(*) FROM platform_audit_log WHERE action = 'business.rebuild' AND business_id = ? AND reason = 'Figures drifted'", a.ID).Scan(&logged)
	if logged != 1 {
		t.Errorf("audit rows: %d", logged)
	}
}
