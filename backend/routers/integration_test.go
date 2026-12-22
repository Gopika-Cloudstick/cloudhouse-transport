package routers_test

// End-to-end tests of staff accounts (a narrower role than the admin) and expense figures against a real PostgreSQL database.
// They run only when TEST_DB_NAME is set, and they must use a database dedicated to tests (never the real one):
//
//	TEST_DB_HOST=localhost TEST_DB_PORT=5432 TEST_DB_USER=... TEST_DB_PASSWORD=... TEST_DB_NAME=cloudhouse_test go test ./routers/
//
// Migrations are applied to that database and test rows are added to it.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/labstack/echo/v4"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/common"
	"cloudhouse-transport/config"
	"cloudhouse-transport/controllers"
	"cloudhouse-transport/models"
	"cloudhouse-transport/routers"
)

var server *echo.Echo

func TestMain(m *testing.M) {
	name := os.Getenv("TEST_DB_NAME")
	if name == "" {
		fmt.Println("skipping integration tests: TEST_DB_NAME is not set")
		os.Exit(0)
	}
	// Safety: only the disposable test database is accepted, never the database named in .env or DB_NAME.
	if err := config.CheckTestDatabaseName(name, config.IntegrationTestDatabase); err != nil {
		fmt.Println("integration tests stopped:", err)
		os.Exit(1)
	}
	for _, key := range []string{"HOST", "PORT", "USER", "PASSWORD", "NAME"} {
		os.Setenv("DB_"+key, os.Getenv("TEST_DB_"+key))
	}
	if os.Getenv("SSL_MODE") == "" {
		os.Setenv("SSL_MODE", "disable")
	}
	os.Setenv("MIGRATIONS_DIR", "../migrations")
	os.Setenv("ADMIN_EMAIL", "seed-admin@test.local")
	os.Setenv("ADMIN_PASSWORD", "seedAdmin123")
	os.Setenv("PLATFORM_ADMIN_EMAIL", platformEmail)
	os.Setenv("PLATFORM_ADMIN_PASSWORD", platformPassword)
	config.Connect()
	// Check the connection itself before migrating, in case host or port lead somewhere unexpected.
	if err := config.VerifyConnectedDatabase(config.IntegrationTestDatabase); err != nil {
		fmt.Println("integration tests stopped:", err)
		os.Exit(1)
	}
	config.RunMigrations()
	config.SeedAdmin()
	config.SeedPlatformAdmin()
	auth.LoadSecret(strings.Repeat("t", 40))
	server = echo.New()
	routers.InitRoutes(server)
	// exports written by the tests go to a temporary folder, never to the service's real export folder
	exportDir, err := os.MkdirTemp("", "cloudhouse-export-test-")
	if err != nil {
		fmt.Println("integration tests stopped:", err)
		os.Exit(1)
	}
	controllers.ExportDir = exportDir
	code := m.Run()
	os.RemoveAll(exportDir)
	os.Exit(code)
}

type result struct {
	Status int
	Body   map[string]interface{}
}

var requestCount atomic.Uint32

func call(t *testing.T, method, path, token string, body interface{}) result {
	t.Helper()
	var reader *bytes.Reader
	if body != nil {
		data, _ := json.Marshal(body)
		reader = bytes.NewReader(data)
	} else {
		reader = bytes.NewReader(nil)
	}
	req := httptest.NewRequest(method, path, reader)
	req.Header.Set("Content-Type", "application/json")
	// a new address for every request, so sign-ins never share a rate-limit bucket
	n := requestCount.Add(1)
	req.RemoteAddr = fmt.Sprintf("10.%d.%d.%d:1234", n>>16&255, n>>8&255, n&255)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	server.ServeHTTP(rec, req)
	out := result{Status: rec.Code}
	_ = json.Unmarshal(rec.Body.Bytes(), &out.Body)
	return out
}

func data(r result) map[string]interface{} {
	m, _ := r.Body["data"].(map[string]interface{})
	return m
}

func unique(prefix string) string {
	return fmt.Sprintf("%s%d@test.local", prefix, time.Now().UnixNano())
}

// createAdmin inserts an admin of business #1 and signs in.
func createAdmin(t *testing.T) (uint, string) {
	return createAdminIn(t, 1)
}

// createAdminIn inserts an admin of the given business (user and membership, as provisioning does) and signs in.
func createAdminIn(t *testing.T, businessID uint) (uint, string) {
	t.Helper()
	hash, _ := common.HashPassword("adminPass123")
	active := true
	admin := models.User{Name: "Test Admin", Email: unique("admin"), PasswordHash: hash, Role: "admin", IsActive: &active}
	if err := config.DB.Create(&admin).Error; err != nil {
		t.Fatal(err)
	}
	membership := models.BusinessMembership{UserID: admin.ID, BusinessID: businessID, Role: "admin", IsActive: true}
	if err := config.DB.Create(&membership).Error; err != nil {
		t.Fatal(err)
	}
	res := call(t, "POST", "/api/v1/login", "", map[string]string{"email": admin.Email, "password": "adminPass123"})
	if res.Status != 200 {
		t.Fatalf("admin login: %d %v", res.Status, res.Body)
	}
	return admin.ID, data(res)["token"].(string)
}

// staffOnlyRefused are the routes a Business Admin may use and Staff may not (the 11 admin-only permissions).
var staffOnlyRefused = map[string]bool{
	"DELETE /customer/:id/delete": true, "DELETE /customer/:customer_id/vehicle/:id/delete": true,
	"PATCH /invoice/:id/cancel": true, "PATCH /invoice/:id/close": true, "PATCH /invoice/:id/reopen": true, "DELETE /invoice/:id/delete": true,
	"DELETE /payment/:id/delete": true, "POST /bank": true, "DELETE /bank/:id/delete": true,
	"GET /expense/summary": true, "DELETE /expense/:id/delete": true,
	"POST /expense-category": true, "PATCH /expense-category/:id/update": true, "DELETE /expense-category/:id/delete": true,
	"POST /staff": true, "GET /staff": true, "PATCH /staff/:id/update": true, "PATCH /staff/:id/reset-password": true, "DELETE /staff/:id/delete": true,
	"PATCH /setting/update": true, "GET /support-sessions": true,
}

func TestStaffPermissionsAndExpenses(t *testing.T) {
	adminID, adminToken := createAdmin(t)
	admin := "/api/v1/users/" + strconv.Itoa(int(adminID))

	// --- create staff: the server generates the password and returns it once; duplicate email rejected
	email := unique("staff")
	res := call(t, "POST", admin+"/staff", adminToken, map[string]interface{}{"name": "Test Staff", "email": email, "phone": "0501234567", "password": "ignored1x"})
	if res.Status != 200 {
		t.Fatalf("create staff: %d %v", res.Status, res.Body)
	}
	staffRow := data(res)["staff"].(map[string]interface{})
	staffID := uint(staffRow["id"].(float64))
	password, _ := data(res)["password"].(string)
	if common.PasswordError(password, email) != "" || password == "ignored1x" {
		t.Fatalf("generated password %q is not valid", password)
	}
	if _, leaked := staffRow["password_hash"]; leaked {
		t.Fatal("the password hash must never be returned")
	}
	if res := call(t, "POST", admin+"/staff", adminToken, map[string]interface{}{"name": "Dup", "email": strings.ToUpper(email), "phone": "0501234567"}); res.Status != http.StatusConflict {
		t.Fatalf("duplicate email: %d", res.Status)
	}
	if res := call(t, "POST", "/api/v1/login", "", map[string]string{"email": email, "password": "wrongPass1"}); res.Status == 200 {
		t.Fatal("wrong password must not sign in")
	}

	// --- staff sign-in (email is case-insensitive) and permissions
	res = call(t, "POST", "/api/v1/login", "", map[string]string{"email": strings.ToUpper(email), "password": password})
	if res.Status != 200 {
		t.Fatalf("staff login: %d %v", res.Status, res.Body)
	}
	staffToken := data(res)["token"].(string)
	staff := "/api/v1/users/" + strconv.Itoa(int(staffID))

	// staff are refused exactly the admin-only routes and may use every other one (ids that do not exist are used, so
	// nothing is changed here); the admin may use them all
	for _, route := range server.Routes() {
		rest, ok := strings.CutPrefix(route.Path, "/api/v1/users/:user_id")
		if !ok {
			continue
		}
		for _, who := range []struct {
			id    uint
			token string
			admin bool
		}{{staffID, staffToken, false}, {adminID, adminToken, true}} {
			path := strings.Replace(route.Path, ":user_id", strconv.Itoa(int(who.id)), 1)
			for _, param := range []string{":id", ":invoice_id", ":customer_id", ":attachment_id"} {
				path = strings.ReplaceAll(path, param, "999999999")
			}
			res := call(t, route.Method, path, who.token, map[string]string{})
			refused := res.Status == http.StatusForbidden || res.Status == http.StatusUnauthorized
			if want := !who.admin && staffOnlyRefused[route.Method+" "+rest]; refused != want {
				t.Errorf("admin=%v on %s %s: got %d, refused=%v want %v", who.admin, route.Method, route.Path, res.Status, refused, want)
			}
		}
	}
	// a token still only works for its own user id
	if res := call(t, "GET", admin+"/expense", staffToken, nil); res.Status != http.StatusForbidden {
		t.Errorf("staff using admin id: %d", res.Status)
	}

	staffDailyWork(t, staff, staffToken, admin, adminToken)

	// --- expenses: staff see and edit their own expenses only; the admin sees, edits and deletes all of them
	cats := call(t, "GET", staff+"/expense-category?active=true", staffToken, nil)
	list, _ := cats.Body["data"].([]interface{})
	if len(list) == 0 {
		t.Fatal("expected seeded categories")
	}
	categoryID := list[0].(map[string]interface{})["id"]
	today := time.Now().In(time.FixedZone("Dubai", 4*3600)).Format("2006-01-02")
	expense := map[string]interface{}{"expense_date": today, "category_id": categoryID, "description": "Diesel", "amount": "100.25", "mode": "Cash"}
	res = call(t, "POST", staff+"/expense", staffToken, expense)
	if res.Status != 200 {
		t.Fatalf("staff create expense: %d %v", res.Status, res.Body)
	}
	staffExpenseID := int(data(res)["id"].(float64))
	expense["amount"] = "50.10"
	res = call(t, "POST", admin+"/expense", adminToken, expense)
	if res.Status != 200 {
		t.Fatalf("admin create expense: %d %v", res.Status, res.Body)
	}
	adminExpenseID := int(data(res)["id"].(float64))
	if res := call(t, "GET", staff+"/expense/"+strconv.Itoa(adminExpenseID), staffToken, nil); res.Status != http.StatusNotFound {
		t.Errorf("staff opening admin expense: %d, want 404", res.Status)
	}
	expense["description"] = "Diesel (edited by staff)"
	if res := call(t, "PATCH", staff+"/expense/"+strconv.Itoa(adminExpenseID)+"/update", staffToken, expense); res.Status != http.StatusNotFound {
		t.Errorf("staff editing admin expense: %d, want 404", res.Status)
	}
	if res := call(t, "PATCH", staff+"/expense/"+strconv.Itoa(staffExpenseID)+"/update", staffToken, expense); res.Status != 200 {
		t.Errorf("staff editing own expense: %d %v", res.Status, res.Body)
	}
	if res := call(t, "DELETE", staff+"/expense/"+strconv.Itoa(staffExpenseID)+"/delete", staffToken, nil); res.Status != http.StatusForbidden {
		t.Errorf("staff deleting own expense: %d, want 403", res.Status)
	}
	// the staff list shows only their own expenses
	for _, row := range call(t, "GET", staff+"/expense?limit=100&page=1", staffToken, nil).Body["message"].(map[string]interface{})["data"].([]interface{}) {
		if uint(row.(map[string]interface{})["created_by"].(float64)) != staffID {
			t.Errorf("staff list shows someone else's expense: %v", row)
		}
	}
	expense["amount"] = "7.00"
	res = call(t, "POST", admin+"/expense", adminToken, expense)
	if res.Status != 200 {
		t.Fatalf("admin create expense: %d %v", res.Status, res.Body)
	}
	if res := call(t, "DELETE", admin+"/expense/"+strconv.Itoa(int(data(res)["id"].(float64)))+"/delete", adminToken, nil); res.Status != 200 {
		t.Errorf("admin deleting an expense: %d %v", res.Status, res.Body)
	}
	if res := call(t, "GET", admin+"/expense/"+strconv.Itoa(staffExpenseID), adminToken, nil); res.Status != 200 {
		t.Errorf("admin opening staff expense: %d", res.Status)
	}
	if res := call(t, "POST", admin+"/expense", adminToken, map[string]interface{}{"expense_date": "2999-01-01", "category_id": categoryID, "description": "x", "amount": "1", "mode": "Cash"}); res.Status != 400 {
		t.Errorf("future expense: %d", res.Status)
	}

	// summary total equals the sum of the listed rows, and the dashboard shows the same figure (the admin's view; staff
	// have no summary and no financial overview)
	query := "?from_date=" + today + "&to_date=" + today
	if dash := data(call(t, "GET", staff+"/dashboard"+query, staffToken, nil)); dash["expenses"] != nil || dash["totals"] == nil {
		t.Errorf("staff dashboard must have totals and no financial overview: %v", dash["expenses"])
	}
	for _, who := range []struct{ base, token string }{{admin, adminToken}} {
		// every page: business 1 is shared by all test runs, so a day can hold more rows than one page
		listed := 0.0
		for page, pages := 1, 1; page <= pages; page++ {
			res = call(t, "GET", fmt.Sprintf("%s/expense%s&limit=100&page=%d", who.base, query, page), who.token, nil)
			message := res.Body["message"].(map[string]interface{})
			pages = int(message["total_pages"].(float64))
			for _, row := range message["data"].([]interface{}) {
				listed += row.(map[string]interface{})["amount"].(float64)
			}
		}
		res = call(t, "GET", who.base+"/expense/summary"+query, who.token, nil)
		summaryTotal := data(res)["summary"].(map[string]interface{})["total"].(float64)
		if fmt.Sprintf("%.2f", listed) != fmt.Sprintf("%.2f", summaryTotal) {
			t.Errorf("summary total %.2f != listed %.2f", summaryTotal, listed)
		}
		res = call(t, "GET", who.base+"/dashboard"+query, who.token, nil)
		dash := data(res)["expenses"].(map[string]interface{})
		if fmt.Sprintf("%.2f", dash["total"].(float64)) != fmt.Sprintf("%.2f", summaryTotal) {
			t.Errorf("dashboard total %v != summary %v", dash["total"], summaryTotal)
		}
		net := dash["received_in_period"].(float64) - dash["total"].(float64)
		if fmt.Sprintf("%.2f", net) != fmt.Sprintf("%.2f", dash["net"].(float64)) {
			t.Errorf("net %v != received - expenses %.2f", dash["net"], net)
		}
	}

	// --- the admin manages staff: add, reset and delete a colleague; staff cannot manage staff at all
	colleagueEmail := unique("colleague")
	if res := call(t, "POST", staff+"/staff", staffToken, map[string]interface{}{"name": "Colleague", "email": colleagueEmail, "phone": "0507654321"}); res.Status != http.StatusForbidden {
		t.Fatalf("staff adding staff: %d, want 403", res.Status)
	}
	res = call(t, "POST", admin+"/staff", adminToken, map[string]interface{}{"name": "Colleague", "email": colleagueEmail, "phone": "0507654321"})
	if res.Status != 200 {
		t.Fatalf("admin adding staff: %d %v", res.Status, res.Body)
	}
	colleagueID := strconv.Itoa(int(data(res)["staff"].(map[string]interface{})["id"].(float64)))
	if res := call(t, "POST", "/api/v1/login", "", map[string]string{"email": colleagueEmail, "password": data(res)["password"].(string)}); res.Status != 200 {
		t.Errorf("colleague login: %d %v", res.Status, res.Body)
	}
	// the list shows the admin too, before the staff, but the admin account cannot be changed through the staff routes
	res = call(t, "GET", admin+"/staff", adminToken, nil)
	if res.Status != 200 {
		t.Fatalf("admin listing staff: %d", res.Status)
	}
	adminListed, staffListed := false, false
	for _, row := range res.Body["data"].([]interface{}) {
		member := row.(map[string]interface{})
		if member["role"] == auth.RoleAdmin && staffListed {
			t.Error("an admin is listed after staff")
		}
		staffListed = staffListed || member["role"] == auth.RoleStaff
		adminListed = adminListed || uint(member["id"].(float64)) == adminID
	}
	if !adminListed || !staffListed {
		t.Errorf("staff list: admin listed %v, staff listed %v", adminListed, staffListed)
	}
	// the admin account (their own included) cannot be changed through the staff routes: only staff accounts are found
	adminRow := admin + "/staff/" + strconv.Itoa(int(adminID))
	if res := call(t, "PATCH", adminRow+"/update", adminToken, map[string]interface{}{"name": "X", "email": unique("x"), "phone": "0501234567", "is_active": false}); res.Status != http.StatusNotFound {
		t.Errorf("deactivating the admin through the staff routes: %d, want 404", res.Status)
	}
	if res := call(t, "PATCH", adminRow+"/reset-password", adminToken, map[string]string{"password": "Hijack2pass"}); res.Status != http.StatusNotFound {
		t.Errorf("resetting the admin through the staff routes: %d, want 404", res.Status)
	}
	if res := call(t, "DELETE", adminRow+"/delete", adminToken, nil); res.Status != http.StatusNotFound {
		t.Errorf("deleting the admin through the staff routes: %d, want 404", res.Status)
	}
	if res := call(t, "PATCH", staff+"/staff/"+colleagueID+"/reset-password", staffToken, map[string]string{"password": "Colleague2pass"}); res.Status != http.StatusForbidden {
		t.Errorf("staff resetting a colleague's password: %d, want 403", res.Status)
	}
	if res := call(t, "PATCH", admin+"/staff/"+colleagueID+"/reset-password", adminToken, map[string]string{"password": "Colleague2pass"}); res.Status != 200 {
		t.Errorf("admin resetting a colleague's password: %d %v", res.Status, res.Body)
	}
	if res := call(t, "DELETE", admin+"/staff/"+colleagueID+"/delete", adminToken, nil); res.Status != 200 {
		t.Errorf("admin deleting a colleague: %d %v", res.Status, res.Body)
	}
	if res := call(t, "PATCH", staff+"/staff/"+strconv.Itoa(int(staffID))+"/update", staffToken, map[string]interface{}{"name": "Test Staff", "email": email, "phone": "0501234567", "is_active": false}); res.Status != http.StatusForbidden {
		t.Errorf("staff deactivating themselves: %d, want 403", res.Status)
	}

	// --- staff with expenses cannot be deleted; deactivation signs them out immediately
	if res := call(t, "DELETE", admin+"/staff/"+strconv.Itoa(int(staffID))+"/delete", adminToken, nil); res.Status != http.StatusConflict {
		t.Errorf("delete staff with expenses: %d", res.Status)
	}

	// --- staff change their own password like the admin: older sessions end, this one gets a fresh token
	res = call(t, "PATCH", staff+"/password", staffToken, map[string]string{"current_password": password, "new_password": "staffPass2", "confirm_password": "staffPass2"})
	if res.Status != 200 {
		t.Fatalf("staff changing own password: %d %v", res.Status, res.Body)
	}
	if res := call(t, "GET", staff+"/session", staffToken, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("old staff session after password change: %d", res.Status)
	}
	staffToken = data(res)["token"].(string)

	// --- reset password: always typed (never generated), checked with the same rules, never sent back, signs out old sessions
	resetPath := admin + "/staff/" + strconv.Itoa(int(staffID)) + "/reset-password"
	if res := call(t, "PATCH", resetPath, adminToken, nil); res.Status != http.StatusBadRequest {
		t.Errorf("reset without a password: %d, want 400", res.Status)
	}
	for _, weak := range []string{"", "short1", "onlyletters", "12345678", email} {
		if res := call(t, "PATCH", resetPath, adminToken, map[string]string{"password": weak}); res.Status != http.StatusBadRequest {
			t.Errorf("typed password %q: %d, want 400", weak, res.Status)
		}
	}
	if res := call(t, "GET", staff+"/session", staffToken, nil); res.Status != 200 {
		t.Errorf("session after refused resets: %d, want 200", res.Status)
	}
	res = call(t, "PATCH", resetPath, adminToken, map[string]string{"password": "Typed2pass"})
	if res.Status != 200 {
		t.Fatalf("reset with typed password: %d %v", res.Status, res.Body)
	}
	if _, sent := res.Body["data"]; sent {
		t.Error("a typed password must not be sent back")
	}
	if res := call(t, "GET", staff+"/expense", staffToken, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("session after typed reset: %d, want 401", res.Status)
	}
	if res := call(t, "POST", "/api/v1/login", "", map[string]string{"email": email, "password": "staffPass2"}); res.Status == 200 {
		t.Error("old password still signs in after a typed reset")
	}
	res = call(t, "POST", "/api/v1/login", "", map[string]string{"email": email, "password": "Typed2pass"})
	if res.Status != 200 {
		t.Fatalf("login with typed password: %d %v", res.Status, res.Body)
	}
	staffToken = data(res)["token"].(string)
	if res := call(t, "PATCH", admin+"/staff/999999999/reset-password", adminToken, nil); res.Status != http.StatusNotFound {
		t.Errorf("reset unknown staff: %d", res.Status)
	}
	if res := call(t, "PATCH", staff+"/staff/"+strconv.Itoa(int(adminID))+"/reset-password", staffToken, nil); res.Status != http.StatusForbidden {
		t.Errorf("staff resetting the admin: %d, want 403", res.Status)
	}

	// --- admin change password signs out older sessions but returns a fresh token
	res = call(t, "PATCH", admin+"/password", adminToken, map[string]string{"current_password": "adminPass123", "new_password": "adminPass456", "confirm_password": "adminPass456"})
	if res.Status != 200 {
		t.Fatalf("change password: %d %v", res.Status, res.Body)
	}
	freshToken := data(res)["token"].(string)
	if res := call(t, "GET", admin+"/expense", adminToken, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("old admin session after password change: %d", res.Status)
	}
	adminToken = freshToken
	if res := call(t, "GET", admin+"/expense", adminToken, nil); res.Status != 200 {
		t.Errorf("fresh admin session: %d", res.Status)
	}

	// --- deactivate
	inactive := false
	if res := call(t, "PATCH", admin+"/staff/"+strconv.Itoa(int(staffID))+"/update", adminToken, map[string]interface{}{"name": "Test Staff", "email": email, "phone": "0501234567", "is_active": inactive}); res.Status != 200 {
		t.Fatalf("deactivate: %d %v", res.Status, res.Body)
	}
	if res := call(t, "GET", staff+"/expense", staffToken, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("deactivated session: %d", res.Status)
	}
	if res := call(t, "POST", "/api/v1/login", "", map[string]string{"email": email, "password": "Typed2pass"}); res.Status != http.StatusUnauthorized {
		t.Errorf("deactivated login: %d", res.Status)
	}
}

// staffDailyWork runs the daily invoice workflow as staff (customer with a vehicle -> invoice -> edit -> payment) and
// checks that closing, cancelling and deleting are left to the admin.
func staffDailyWork(t *testing.T, staff, staffToken, admin, adminToken string) {
	t.Helper()
	must := func(step string, r result) map[string]interface{} {
		t.Helper()
		if r.Status != 200 {
			t.Fatalf("staff %s: %d %v", step, r.Status, r.Body)
		}
		return data(r)
	}
	id := func(row map[string]interface{}) string { return strconv.Itoa(int(row["id"].(float64))) }

	session := must("session", call(t, "GET", staff+"/session", staffToken, nil))
	if _, leaked := session["password_hash"]; leaked || session["role"] != auth.RoleStaff ||
		len(session["permissions"].([]interface{})) != len(auth.PermissionsFor(auth.RoleStaff)) {
		t.Errorf("staff session: %v", session)
	}
	if business, ok := session["business"].(map[string]interface{}); !ok || business["currency"] != "AED" || business["timezone"] != "Asia/Dubai" || business["tax_label"] == "" {
		t.Errorf("session business: %v", session["business"])
	}

	stamp := time.Now().UnixNano()
	plate := fmt.Sprintf("DXB %d", stamp)
	customer := map[string]interface{}{"name": "Walk In", "company": "Staff Test Co", "phone": fmt.Sprintf("%010d", stamp/1000%10000000000), "vehicles": []map[string]string{{"vehicle_number": plate}}}
	customerID := id(must("create customer", call(t, "POST", staff+"/customer", staffToken, customer)))
	customer["notes"] = "updated by staff"
	must("edit customer", call(t, "PATCH", staff+"/customer/"+customerID+"/update", staffToken, customer))
	must("open customer", call(t, "GET", staff+"/customer/"+customerID, staffToken, nil))
	vehicles := call(t, "GET", staff+"/customer/"+customerID+"/vehicle", staffToken, nil)
	vehicle := vehicles.Body["message"].(map[string]interface{})["data"].([]interface{})[0].(map[string]interface{})
	must("company details", call(t, "GET", staff+"/setting", staffToken, nil))

	today := time.Now().In(time.FixedZone("Dubai", 4*3600)).Format("2006-01-02")
	customerNumber, _ := strconv.Atoi(customerID)
	invoice := map[string]interface{}{"customer_id": customerNumber, "vehicle_id": vehicle["id"], "currency": "AED", "issue_date": today, "due_date": today,
		"items": []map[string]interface{}{{"description": "Trip", "quantity": "1", "unit_price": "100", "discount_percent": "0", "tax_percent": "5"}}}
	invoiceID := id(must("create invoice", call(t, "POST", staff+"/invoice", staffToken, invoice)))
	invoice["notes"] = "edited"
	must("edit invoice", call(t, "PATCH", staff+"/invoice/"+invoiceID+"/update", staffToken, invoice))
	must("record payment", call(t, "POST", staff+"/invoice/"+invoiceID+"/payment", staffToken, map[string]string{"amount": "40", "paid_on": today, "mode": "Cash"}))
	opened := must("open invoice", call(t, "GET", staff+"/invoice/"+invoiceID, staffToken, nil))
	if opened["status"] != "partial" || opened["paid_amount"].(float64) != 40 {
		t.Errorf("invoice after payment: %v %v", opened["status"], opened["paid_amount"])
	}
	paymentID := id(opened["payments"].([]interface{})[0].(map[string]interface{}))

	// the same billing totals as the admin, without the company's financial overview
	staffDash := must("dashboard", call(t, "GET", staff+"/dashboard", staffToken, nil))
	adminDash := data(call(t, "GET", admin+"/dashboard", adminToken, nil))
	if fmt.Sprint(staffDash["totals"]) != fmt.Sprint(adminDash["totals"]) {
		t.Errorf("staff totals %v != admin totals %v", staffDash["totals"], adminDash["totals"])
	}
	if staffDash["expenses"] != nil || adminDash["expenses"] == nil {
		t.Errorf("financial overview: staff %v, admin %v", staffDash["expenses"], adminDash["expenses"])
	}

	// closing, reopening, cancelling and deleting are for the admin
	for _, action := range []string{"close", "reopen", "cancel"} {
		if res := call(t, "PATCH", staff+"/invoice/"+invoiceID+"/"+action, staffToken, map[string]string{}); res.Status != http.StatusForbidden {
			t.Errorf("staff %s invoice: %d, want 403", action, res.Status)
		}
		must(action+" invoice", call(t, "PATCH", admin+"/invoice/"+invoiceID+"/"+action, adminToken, map[string]string{}))
	}
	for _, path := range []string{"/payment/" + paymentID + "/delete", "/invoice/" + invoiceID + "/delete",
		"/customer/" + customerID + "/vehicle/" + id(vehicle) + "/delete", "/customer/" + customerID + "/delete"} {
		if res := call(t, "DELETE", staff+path, staffToken, nil); res.Status != http.StatusForbidden {
			t.Errorf("staff DELETE %s: %d, want 403", path, res.Status)
		}
		must("delete "+path, call(t, "DELETE", admin+path, adminToken, nil))
	}
}
