package routers_test

import (
	"fmt"
	"net/http"
	"strconv"
	"testing"
	"time"
)

// As POS's wizard, a business can be put on a plan while it is created; the list then shows the plan, its price and
// the seats ("1 admin + 0 staff").
func TestCreateBusinessOnAPlan(t *testing.T) {
	token := platformLogin(t)

	// billing off: a plan is refused and nothing is created
	stamp := time.Now().UnixNano()
	refused := call(t, "POST", platform+"/businesses", token, map[string]interface{}{
		"name": fmt.Sprintf("Refused %d", stamp), "code": fmt.Sprintf("refused-%d", stamp), "country": "AE", "currency": "AED", "timezone": "Asia/Dubai",
		"staff": map[string]string{"name": "Owner", "email": unique("refused")}, "plan_id": 1})
	if refused.Status != http.StatusBadRequest {
		t.Errorf("plan with billing off: %d %v", refused.Status, refused.Body)
	}

	billingOn(t)
	planID := createPlan(t, token, planBody(fmt.Sprintf("Wizard plan %d", stamp), []string{}, nil))
	if res := call(t, "POST", platform+"/businesses", token, map[string]interface{}{
		"name": fmt.Sprintf("Bad plan %d", stamp), "code": fmt.Sprintf("badplan-%d", stamp), "country": "AE", "currency": "AED", "timezone": "Asia/Dubai",
		"staff": map[string]string{"name": "Owner", "email": unique("badplan")}, "plan_id": 999999999}); res.Status != http.StatusBadRequest {
		t.Errorf("unknown plan: %d %v", res.Status, res.Body)
	}

	businessID, _, _, _ := provision(t, token, map[string]interface{}{"plan_id": planID})
	billing := data(call(t, "GET", platform+"/businesses/"+strconv.Itoa(int(businessID))+"/billing", token, nil))
	sub, ok := billing["subscription"].(map[string]interface{})
	if !ok || uint(sub["plan_id"].(float64)) != planID || sub["status"] != "trial" {
		t.Fatalf("subscription after create: %v", billing["subscription"])
	}

	business := data(call(t, "GET", platform+"/businesses/"+strconv.Itoa(int(businessID)), token, nil))["business"].(map[string]interface{})
	list := data(call(t, "GET", platform+"/businesses?status=all&search="+business["code"].(string), token, nil))
	row := list["rows"].([]interface{})[0].(map[string]interface{})
	if row["plan_price"].(float64) != 199 || row["plan_currency"] != "AED" || row["plan_cycle"] != "monthly" || row["user_count"].(float64) != 1 {
		t.Errorf("list row: %v", row)
	}
}
