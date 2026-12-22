package routers_test

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
)

func appPath(userID uint) string { return "/api/v1/users/" + strconv.Itoa(int(userID)) }

// staffIn adds a staff member to the business through the app and signs them in.
func staffIn(t *testing.T, adminPath, adminToken string) (uint, string) {
	t.Helper()
	email := unique("p3staff")
	res := call(t, "POST", adminPath+"/staff", adminToken, map[string]interface{}{"name": "Phase Three", "email": email, "phone": "0501231234"})
	if res.Status != 200 {
		t.Fatalf("add staff: %d %v", res.Status, res.Body)
	}
	id := uint(data(res)["staff"].(map[string]interface{})["id"].(float64))
	_, token := appLogin(t, email, data(res)["password"].(string))
	if token == "" {
		t.Fatal("staff login failed")
	}
	return id, token
}

func strings_(v interface{}) []string {
	var out []string
	for _, item := range v.([]interface{}) {
		out = append(out, item.(string))
	}
	return out
}

func contains(list []string, want string) bool {
	for _, item := range list {
		if item == want {
			return true
		}
	}
	return false
}

func TestModulesAreEnforced(t *testing.T) {
	token := platformLogin(t)
	businessID, adminID, email, password := provision(t, token, nil)
	_, adminToken := appLogin(t, email, password)
	admin := appPath(adminID)
	modulesPath := fmt.Sprintf("%s/businesses/%d/modules", platform, businessID)

	// a new business gets every default module
	session := data(call(t, "GET", admin+"/session", adminToken, nil))
	if mods := strings_(session["modules"]); !contains(mods, "expenses") || !contains(mods, "invoices") || !contains(mods, "staff") {
		t.Fatalf("default modules: %v", mods)
	}
	expense := map[string]interface{}{"expense_date": dubaiToday(), "amount": "12.50", "category_id": categoryOf(t, businessID), "mode": "Cash", "description": "Module test"}
	res := call(t, "POST", admin+"/expense", adminToken, expense)
	if res.Status != 200 {
		t.Fatalf("expense with module on: %d %v", res.Status, res.Body)
	}
	expenseID := strconv.Itoa(int(data(res)["id"].(float64)))

	// unknown modules and missing dependencies are refused
	for _, bad := range [][]string{{"dashboard", "customers", "staff", "rockets"}, {"dashboard", "invoices", "staff"}} {
		if res := call(t, "PUT", modulesPath, token, map[string]interface{}{"enabled": bad}); res.Status != http.StatusBadRequest {
			t.Errorf("modules %v: %d, want 400", bad, res.Status)
		}
	}
	// turn expenses off: its API refuses with 403, it leaves the session, its data stays. The core dashboard is left out of
	// the request and stays on: core modules cannot be turned off.
	res = call(t, "PUT", modulesPath, token, map[string]interface{}{"enabled": []string{"customers", "invoices", "staff"}})
	if res.Status != 200 {
		t.Fatalf("turn expenses off: %d %v", res.Status, res.Body)
	}
	for _, row := range res.Body["data"].([]interface{}) {
		m := row.(map[string]interface{})
		if m["key"] == "dashboard" && m["enabled"] != true {
			t.Error("the core dashboard module was turned off")
		}
	}
	for _, route := range []struct{ method, path string }{
		{"GET", "/expense"}, {"POST", "/expense"}, {"GET", "/expense/" + expenseID}, {"GET", "/expense/summary"},
		{"DELETE", "/expense/" + expenseID + "/delete"}, {"GET", "/expense-category"}, {"POST", "/expense-category"},
	} {
		res := call(t, route.method, admin+route.path, adminToken, expense)
		if res.Status != http.StatusForbidden || !strings.Contains(fmt.Sprint(res.Body["error"]), "turned off") {
			t.Errorf("%s %s with expenses off: %d %v", route.method, route.path, res.Status, res.Body)
		}
	}
	session = data(call(t, "GET", admin+"/session", adminToken, nil))
	if contains(strings_(session["modules"]), "expenses") {
		t.Error("session still lists expenses")
	}
	for _, perm := range strings_(session["permissions"]) {
		if strings.HasPrefix(perm, "expense") || perm == auth.PermDashboardFinance {
			t.Errorf("session still has %s", perm)
		}
	}
	if dash := data(call(t, "GET", admin+"/dashboard", adminToken, nil)); dash["expenses"] != nil {
		t.Error("financial overview shown with expenses off")
	}
	// other modules keep working
	if res := call(t, "GET", admin+"/customer", adminToken, nil); res.Status != 200 {
		t.Errorf("customers with expenses off: %d", res.Status)
	}
	if countRows(t, "expenses", businessID) != 1 {
		t.Error("turning a module off deleted its data")
	}
	// the change is audited and, when turned back on, the data is there again
	if actions := auditActions(t, businessID); !contains(actions, "business.modules") {
		t.Errorf("module change not audited: %v", actions)
	}
	if res := call(t, "PUT", modulesPath, token, map[string]interface{}{"enabled": []string{"dashboard", "customers", "invoices", "staff", "expenses"}}); res.Status != 200 {
		t.Fatalf("turn expenses on: %d %v", res.Status, res.Body)
	}
	if res := call(t, "GET", admin+"/expense/"+expenseID, adminToken, nil); res.Status != 200 {
		t.Errorf("expense after turning the module back on: %d", res.Status)
	}

	// invoices off also needs nothing else; customers off is refused while invoices are on
	if res := call(t, "PUT", modulesPath, token, map[string]interface{}{"enabled": []string{"dashboard", "invoices", "staff", "expenses"}}); res.Status != http.StatusBadRequest {
		t.Errorf("customers off with invoices on: %d, want 400", res.Status)
	}
	if res := call(t, "PUT", modulesPath, token, map[string]interface{}{"enabled": []string{"dashboard", "customers", "staff", "expenses"}}); res.Status != 200 {
		t.Fatalf("invoices off: %d %v", res.Status, res.Body)
	}
	if res := call(t, "GET", admin+"/invoice", adminToken, nil); res.Status != http.StatusForbidden {
		t.Errorf("GET /invoice with invoices off: %d, want 403", res.Status)
	}
	// bank accounts and settings belong to no module: always there
	for _, path := range []string{"/bank", "/setting"} {
		if res := call(t, "GET", admin+path, adminToken, nil); res.Status != 200 {
			t.Errorf("GET %s with invoices off: %d", path, res.Status)
		}
	}

	// module states are per business: business 1 is untouched
	if !auth.LoadModules(1)["invoices"] || !auth.LoadModules(1)["expenses"] {
		t.Error("another business's modules changed")
	}
	// a business admin cannot reach the console's module routes
	if res := call(t, "PUT", modulesPath, adminToken, map[string]interface{}{"enabled": []string{"dashboard"}}); res.Status != http.StatusUnauthorized {
		t.Errorf("business admin on console modules: %d, want 401", res.Status)
	}
	// provisioning with a module choice stores it
	other, _, _, _ := provision(t, token, map[string]interface{}{"modules": []string{"dashboard", "customers", "staff"}})
	if on := auth.LoadModules(other); on["invoices"] || on["expenses"] || !on["customers"] {
		t.Errorf("provisioned modules: %v", on)
	}
	if res := call(t, "POST", platform+"/businesses", token, map[string]interface{}{"name": "Bad Mods", "code": unique("badmods"), "currency": "AED", "timezone": "Asia/Dubai",
		"admin": map[string]string{"name": "X", "email": unique("x"), "phone": "0501112222"}, "modules": []string{"dashboard", "invoices"}}); res.Status != http.StatusBadRequest {
		t.Errorf("provision with a missing dependency: %d, want 400", res.Status)
	}
	catalog := call(t, "GET", platform+"/modules", token, nil)
	if catalog.Status != 200 || len(catalog.Body["data"].([]interface{})) < 5 {
		t.Errorf("catalog: %d %v", catalog.Status, catalog.Body)
	}
}

func categoryOf(t *testing.T, businessID uint) uint {
	t.Helper()
	var id uint
	config.DB.Raw("SELECT id FROM expense_categories WHERE business_id = ? AND is_active ORDER BY id LIMIT 1", businessID).Scan(&id)
	if id == 0 {
		t.Fatal("no expense category")
	}
	return id
}

// TestStaffRefusedAdminOnlyPermissions checks every one of the 11 admin-only permissions against real records.
func TestStaffRefusedAdminOnlyPermissions(t *testing.T) {
	token := platformLogin(t)
	businessID, adminID, email, password := provision(t, token, nil)
	_, adminToken := appLogin(t, email, password)
	admin := appPath(adminID)
	staffID, staffToken := staffIn(t, admin, adminToken)
	staff := appPath(staffID)
	must := func(step string, r result) string {
		t.Helper()
		if r.Status != 200 {
			t.Fatalf("%s: %d %v", step, r.Status, r.Body)
		}
		return idOf(t, step, r)
	}
	customer := must("customer", call(t, "POST", admin+"/customer", adminToken, map[string]interface{}{"name": "Perm Customer", "phone": "0501230000", "vehicles": []map[string]string{{"vehicle_number": plate("P")}}}))
	bank := must("bank", call(t, "POST", admin+"/bank", adminToken, map[string]string{"name": unique("Perm Bank")}))
	customerNumber, _ := strconv.Atoi(customer)
	vehicleNumber := vehicleOf(t, admin, adminToken, customer)
	invoice := must("invoice", call(t, "POST", admin+"/invoice", adminToken, map[string]interface{}{"customer_id": customerNumber, "vehicle_id": vehicleNumber, "issue_date": dubaiToday(), "due_date": dubaiToday(), "currency": "AED",
		"items": []map[string]interface{}{{"description": "Trip", "quantity": "1", "unit_price": "100", "discount_percent": "0", "tax_percent": "5"}}}))
	if res := call(t, "POST", admin+"/invoice/"+invoice+"/payment", adminToken, map[string]string{"amount": "10", "paid_on": dubaiToday(), "mode": "Cash"}); res.Status != 200 {
		t.Fatalf("payment: %d %v", res.Status, res.Body)
	}
	payment := strconv.Itoa(int(data(call(t, "GET", admin+"/invoice/"+invoice, adminToken, nil))["payments"].([]interface{})[0].(map[string]interface{})["id"].(float64)))
	category := categoryOf(t, businessID)
	expense := must("expense", call(t, "POST", staff+"/expense", staffToken, map[string]interface{}{"expense_date": dubaiToday(), "amount": "5.00", "category_id": category, "mode": "Cash", "description": "Staff fuel"}))
	before := snapshot(t, businessID)

	refused := []struct{ perm, method, path string }{
		{auth.PermDashboardFinance, "GET", "/expense/summary"},
		{auth.PermCustomerDelete, "DELETE", "/customer/" + customer + "/delete"},
		{auth.PermInvoiceManage, "PATCH", "/invoice/" + invoice + "/cancel"},
		{auth.PermInvoiceDelete, "DELETE", "/invoice/" + invoice + "/delete"},
		{auth.PermPaymentDelete, "DELETE", "/payment/" + payment + "/delete"},
		{auth.PermBankManage, "POST", "/bank"},
		{auth.PermBankManage, "DELETE", "/bank/" + bank + "/delete"},
		{auth.PermExpenseDelete, "DELETE", "/expense/" + expense + "/delete"},
		{auth.PermExpenseCategoryManage, "POST", "/expense-category"},
		{auth.PermStaffManage, "GET", "/staff"},
		{auth.PermStaffManage, "PATCH", "/staff/" + strconv.Itoa(int(staffID)) + "/reset-password"},
		{auth.PermSettingsManage, "PATCH", "/setting/update"},
	}
	seen := map[string]bool{}
	for _, r := range refused {
		seen[r.perm] = true
		if res := call(t, r.method, staff+r.path, staffToken, map[string]interface{}{"name": "X", "bank_name": "X", "company_name": "X"}); res.Status != http.StatusForbidden {
			t.Errorf("staff %s %s (%s): %d, want 403", r.method, r.path, r.perm, res.Status)
		}
	}
	// the refused requests changed nothing
	if after := snapshot(t, businessID); after != before {
		t.Errorf("a refused staff request changed data:\nbefore %s\nafter  %s", before, after)
	}
	// expense.view_all: staff list holds only their own rows
	must("admin expense", call(t, "POST", admin+"/expense", adminToken, map[string]interface{}{"expense_date": dubaiToday(), "amount": "6.00", "category_id": category, "mode": "Cash", "description": "Admin fuel"}))
	seen[auth.PermExpenseViewAll] = true
	list := call(t, "GET", staff+"/expense", staffToken, nil).Body["message"].(map[string]interface{})["data"].([]interface{})
	if len(list) != 1 {
		t.Errorf("staff expense list: %d rows, want only their own 1", len(list))
	}
	if len(seen) != 11 {
		t.Errorf("checked %d admin-only permissions, want 11", len(seen))
	}
	if countRows(t, "customers", businessID) != 1 || countRows(t, "invoices", businessID) != 1 || countRows(t, "payments", businessID) != 1 || countRows(t, "banks", businessID) != 1 {
		t.Error("a refused staff request changed data")
	}
	// and the admin may do every one of them
	if res := call(t, "GET", admin+"/expense/summary", adminToken, nil); res.Status != 200 {
		t.Errorf("admin summary: %d", res.Status)
	}
	if res := call(t, "PATCH", admin+"/invoice/"+invoice+"/cancel", adminToken, map[string]string{}); res.Status != 200 {
		t.Errorf("admin cancel: %d %v", res.Status, res.Body)
	}
}

func TestPlatformSettingsLocaleAndLogo(t *testing.T) {
	token := platformLogin(t)
	businessID, adminID, email, password := provision(t, token, map[string]interface{}{"currency": "SAR", "timezone": "Asia/Riyadh"})
	_, adminToken := appLogin(t, email, password)
	admin := appPath(adminID)
	base := fmt.Sprintf("%s/businesses/%d", platform, businessID)

	// settings: read, validated update, the app sees the same values, audited
	res := call(t, "GET", base+"/settings", token, nil)
	if res.Status != 200 {
		t.Fatalf("get settings: %d %v", res.Status, res.Body)
	}
	if res := call(t, "PATCH", base+"/settings", token, map[string]interface{}{"company_name": ""}); res.Status != http.StatusBadRequest {
		t.Errorf("empty company name: %d, want 400", res.Status)
	}
	if res := call(t, "PATCH", base+"/settings", token, map[string]interface{}{"tax_label": strings.Repeat("x", 21)}); res.Status != http.StatusBadRequest {
		t.Errorf("long tax label: %d, want 400", res.Status)
	}
	update := map[string]interface{}{"company_name": "Riyadh Haulage", "tax_label": "VAT (KSA)", "tax_id_label": "VAT No.", "invoice_footer_note": "Thank you", "default_payment_terms": "Net 30"}
	res = call(t, "PATCH", base+"/settings", token, update)
	if res.Status != 200 {
		t.Fatalf("update settings: %d %v", res.Status, res.Body)
	}
	app := data(call(t, "GET", admin+"/setting", adminToken, nil))
	for key, want := range update {
		if app[key] != want {
			t.Errorf("app setting %s = %v, want %v", key, app[key], want)
		}
	}
	session := data(call(t, "GET", admin+"/session", adminToken, nil))["business"].(map[string]interface{})
	if session["currency"] != "SAR" || session["timezone"] != "Asia/Riyadh" || session["tax_label"] != "VAT (KSA)" || session["currency_decimals"] != float64(2) {
		t.Errorf("session business: %v", session)
	}
	// business 1's settings are untouched
	var name string
	config.DB.Raw("SELECT company_name FROM settings WHERE business_id = 1").Scan(&name)
	if name == "Riyadh Haulage" {
		t.Error("another business's settings changed")
	}

	// locale: invalid values refused; changeable while empty; locked once there is an invoice
	for _, bad := range []map[string]string{{"currency": "XYZ", "timezone": "Asia/Riyadh"}, {"currency": "SAR", "timezone": "Mars/Base"}, {"currency": "KWD", "timezone": "Asia/Kuwait"}} {
		if res := call(t, "PATCH", base+"/locale", token, bad); res.Status != http.StatusBadRequest {
			t.Errorf("locale %v: %d, want 400", bad, res.Status)
		}
	}
	customer := idOf(t, "customer", call(t, "POST", admin+"/customer", adminToken, map[string]interface{}{"name": "Locale Customer", "phone": "0501230001", "vehicles": []map[string]string{{"vehicle_number": plate("L")}}}))
	if res := call(t, "PATCH", base+"/locale", token, map[string]string{"currency": "QAR", "timezone": "Asia/Qatar"}); res.Status != 200 {
		t.Fatalf("locale while empty: %d %v", res.Status, res.Body)
	}
	if got := data(call(t, "GET", admin+"/customer/"+customer, adminToken, nil)); got["default_currency"] != "QAR" {
		t.Errorf("customer currency after the change: %v", got["default_currency"])
	}
	customerNumber, _ := strconv.Atoi(customer)
	vehicleNumber := vehicleOf(t, admin, adminToken, customer)
	if res := call(t, "POST", admin+"/invoice", adminToken, map[string]interface{}{"customer_id": customerNumber, "vehicle_id": vehicleNumber, "issue_date": dubaiToday(), "due_date": dubaiToday(), "currency": "QAR",
		"items": []map[string]interface{}{{"description": "Trip", "quantity": "1", "unit_price": "50", "discount_percent": "0", "tax_percent": "0"}}}); res.Status != 200 {
		t.Fatalf("invoice: %d %v", res.Status, res.Body)
	}
	if res := call(t, "PATCH", base+"/locale", token, map[string]string{"currency": "SAR", "timezone": "Asia/Qatar"}); res.Status != http.StatusConflict {
		t.Errorf("currency change with invoices: %d, want 409", res.Status)
	}
	if res := call(t, "PATCH", base+"/locale", token, map[string]string{"currency": "QAR", "timezone": "Asia/Dubai"}); res.Status != 200 {
		t.Errorf("time zone change with invoices: %d %v", res.Status, res.Body)
	}

	// logo: refused types and sizes, accepted PNG served to the console and the app with an ETag, removed
	upload := func(name string, content []byte) result {
		t.Helper()
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		part, _ := form.CreateFormFile("logo", name)
		part.Write(content)
		form.Close()
		req := httptest.NewRequest("PUT", base+"/logo", &body)
		req.Header.Set("Content-Type", form.FormDataContentType())
		req.Header.Set("Authorization", "Bearer "+token)
		req.RemoteAddr = "10.250.0.1:1234"
		rec := httptest.NewRecorder()
		server.ServeHTTP(rec, req)
		return result{Status: rec.Code}
	}
	svg := []byte(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`)
	if res := upload("logo.png", svg); res.Status != http.StatusBadRequest {
		t.Errorf("SVG named .png: %d, want 400", res.Status)
	}
	if res := upload("logo.png", []byte("plain text")); res.Status != http.StatusBadRequest {
		t.Errorf("text file: %d, want 400", res.Status)
	}
	big := append(pngBytes(t, 32), make([]byte, 1<<20)...)
	if res := upload("logo.png", big); res.Status != http.StatusBadRequest {
		t.Errorf("file over 1 MB: %d, want 400", res.Status)
	}
	if res := upload("logo.png", pngBytes(t, 8)); res.Status != http.StatusBadRequest {
		t.Errorf("image under 16 px: %d, want 400", res.Status)
	}
	logo := pngBytes(t, 64)
	if res := upload("logo.png", logo); res.Status != 200 {
		t.Fatalf("PNG logo: %d", res.Status)
	}
	fetch := func(path, bearer, etag string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", path, nil)
		req.Header.Set("Authorization", "Bearer "+bearer)
		if etag != "" {
			req.Header.Set("If-None-Match", etag)
		}
		req.RemoteAddr = "10.250.0.2:1234"
		rec := httptest.NewRecorder()
		server.ServeHTTP(rec, req)
		return rec
	}
	got := fetch(admin+"/business/logo", adminToken, "")
	if got.Code != 200 || got.Header().Get("Content-Type") != "image/png" || !bytes.Equal(got.Body.Bytes(), logo) || got.Header().Get("ETag") == "" {
		t.Errorf("app logo: %d %s", got.Code, got.Header().Get("Content-Type"))
	}
	if again := fetch(admin+"/business/logo", adminToken, got.Header().Get("ETag")); again.Code != http.StatusNotModified {
		t.Errorf("logo with matching ETag: %d, want 304", again.Code)
	}
	if console := fetch(base+"/logo", token, ""); console.Code != 200 || !bytes.Equal(console.Body.Bytes(), logo) {
		t.Errorf("console logo: %d", console.Code)
	}
	if session := data(call(t, "GET", admin+"/session", adminToken, nil))["business"].(map[string]interface{}); session["logo_updated_at"] == nil {
		t.Error("session has no logo date")
	}
	// another business's admin gets their own (absent) logo, never this one
	otherID, otherToken := createAdmin(t)
	if other := fetch(appPath(otherID)+"/business/logo", otherToken, ""); bytes.Equal(other.Body.Bytes(), logo) {
		t.Error("another business got this business's logo")
	}
	if res := call(t, "DELETE", base+"/logo", token, nil); res.Status != 200 {
		t.Errorf("remove logo: %d", res.Status)
	}
	if gone := fetch(admin+"/business/logo", adminToken, ""); gone.Code != http.StatusNotFound {
		t.Errorf("logo after removal: %d, want 404", gone.Code)
	}

	actions := auditActions(t, businessID)
	for _, want := range []string{"business.settings", "business.locale", "business.logo"} {
		if !contains(actions, want) {
			t.Errorf("%s not audited: %v", want, actions)
		}
	}
}

func pngBytes(t *testing.T, size int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, size, size))
	for x := 0; x < size; x++ {
		img.Set(x, x, color.RGBA{0, 120, 200, 255})
	}
	var out bytes.Buffer
	if err := png.Encode(&out, img); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func vehicleOf(t *testing.T, base, token, customer string) int {
	t.Helper()
	res := call(t, "GET", base+"/customer/"+customer+"/vehicle", token, nil)
	rows, _ := res.Body["message"].(map[string]interface{})["data"].([]interface{})
	if len(rows) == 0 {
		t.Fatalf("customer %s has no vehicle: %v", customer, res.Body)
	}
	return int(rows[0].(map[string]interface{})["id"].(float64))
}

func plate(prefix string) string {
	return fmt.Sprintf("%s %d", prefix, time.Now().UnixNano()%100000000)
}
