package routers_test

// Tenancy isolation: two businesses with a full set of data each, and every business API attacked from one with the
// other's ids. A must never read, change or delete B's records, B's records must not show in A's lists or totals,
// and a request that references B's records must not create anything. TestIsolationCoversEveryRoute fails when a new
// business route has no case here, so a new module cannot skip these checks.

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"cloudhouse-transport/config"
)

// tenant is one test business with one record of every kind, created through the API like the app does.
type tenant struct {
	ID         uint
	Marker     string // unique text in every record of this business, to spot it in another business's responses
	Currency   string
	AdminID    uint
	Token      string
	Base       string // /api/v1/users/<admin id>
	Customer   string
	Vehicle    string
	Plate      string
	Invoice    string
	Payment    string
	Bank       string
	BankName   string
	Category   string
	Expense    string
	Attachment string
	Staff      string
}

func dubaiToday() string {
	return time.Now().In(time.FixedZone("Dubai", 4*3600)).Format("2006-01-02")
}

// insertBusiness adds a business with its settings and one expense category, as provisioning will.
func insertBusiness(t *testing.T, marker, currency, timezone string) uint {
	t.Helper()
	var id uint
	err := config.DB.Raw(`INSERT INTO businesses (name, code, currency, timezone) VALUES (?, ?, ?, ?) RETURNING id`,
		"Business "+marker, strings.ToLower(marker), currency, timezone).Scan(&id).Error
	if err != nil || id == 0 {
		t.Fatalf("insert business: %v", err)
	}
	if err := config.DB.Exec(`INSERT INTO settings (business_id, company_name) VALUES (?, ?)`, id, "Company "+marker).Error; err != nil {
		t.Fatalf("insert settings: %v", err)
	}
	if err := config.DB.Exec(`INSERT INTO expense_categories (business_id, name, is_active) VALUES (?, ?, true)`, id, "Fuel "+marker).Error; err != nil {
		t.Fatalf("insert category: %v", err)
	}
	return id
}

func idOf(t *testing.T, label string, r result, keys ...string) string {
	t.Helper()
	if r.Status != http.StatusOK {
		t.Fatalf("%s: %d %v", label, r.Status, r.Body)
	}
	row := data(r)
	for _, key := range keys {
		row, _ = row[key].(map[string]interface{})
	}
	value, ok := row["id"].(float64)
	if !ok {
		t.Fatalf("%s: no id in %v", label, r.Body)
	}
	return strconv.Itoa(int(value))
}

func newTenant(t *testing.T, label, currency string) tenant {
	t.Helper()
	stamp := time.Now().UnixNano()
	tn := tenant{Marker: fmt.Sprintf("ISO%s%d", label, stamp), Currency: currency}
	tn.ID = insertBusiness(t, tn.Marker, currency, "Asia/Dubai")
	tn.AdminID, tn.Token = createAdminIn(t, tn.ID)
	tn.Base = "/api/v1/users/" + strconv.Itoa(int(tn.AdminID))
	today := dubaiToday()

	// the same plate in both businesses: vehicle numbers are unique per business only
	tn.Plate = fmt.Sprintf("ISO %d", stamp%100000000)
	customer := map[string]interface{}{"name": "Customer " + tn.Marker, "company": tn.Marker, "phone": fmt.Sprintf("%010d", stamp/1000%10000000000),
		"vehicles": []map[string]string{{"vehicle_number": tn.Plate}}}
	tn.Customer = idOf(t, "create customer", call(t, "POST", tn.Base+"/customer", tn.Token, customer))
	vehicles := call(t, "GET", tn.Base+"/customer/"+tn.Customer+"/vehicle", tn.Token, nil)
	tn.Vehicle = strconv.Itoa(int(vehicles.Body["message"].(map[string]interface{})["data"].([]interface{})[0].(map[string]interface{})["id"].(float64)))

	tn.BankName = "Bank " + tn.Marker
	tn.Bank = idOf(t, "create bank", call(t, "POST", tn.Base+"/bank", tn.Token, map[string]string{"name": tn.BankName}))

	customerNumber, _ := strconv.Atoi(tn.Customer)
	vehicleNumber, _ := strconv.Atoi(tn.Vehicle)
	invoice := map[string]interface{}{"customer_id": customerNumber, "vehicle_id": vehicleNumber, "currency": currency, "issue_date": today, "due_date": today,
		"notes": tn.Marker, "items": []map[string]interface{}{{"description": "Trip " + tn.Marker, "quantity": "1", "unit_price": "100", "discount_percent": "0", "tax_percent": "5"}}}
	tn.Invoice = idOf(t, "create invoice", call(t, "POST", tn.Base+"/invoice", tn.Token, invoice))
	if res := call(t, "POST", tn.Base+"/invoice/"+tn.Invoice+"/payment", tn.Token, map[string]string{"amount": "40", "paid_on": today, "mode": "Cash"}); res.Status != 200 {
		t.Fatalf("record payment: %d %v", res.Status, res.Body)
	}
	opened := data(call(t, "GET", tn.Base+"/invoice/"+tn.Invoice, tn.Token, nil))
	tn.Payment = strconv.Itoa(int(opened["payments"].([]interface{})[0].(map[string]interface{})["id"].(float64)))

	var categoryID int
	config.DB.Raw("SELECT id FROM expense_categories WHERE business_id = ? ORDER BY id LIMIT 1", tn.ID).Scan(&categoryID)
	tn.Category = strconv.Itoa(categoryID)
	expense := map[string]interface{}{"expense_date": today, "category_id": categoryID, "description": "Expense " + tn.Marker, "amount": "12.34", "mode": "Cash"}
	res := callMultipart(t, "POST", tn.Base+"/expense", tn.Token, expense, map[string][]byte{"bill.pdf": attachmentPDF})
	tn.Expense = idOf(t, "create expense", res)
	tn.Attachment = strconv.Itoa(attachmentIDs(res)[0])

	tn.Staff = idOf(t, "create staff", call(t, "POST", tn.Base+"/staff", tn.Token,
		map[string]interface{}{"name": "Staff " + tn.Marker, "email": unique("iso-staff"), "phone": "0501234567"}), "staff")
	return tn
}

// snapshot is every row of the business's data, to prove that nothing in it changed.
func snapshot(t *testing.T, businessID uint) string {
	t.Helper()
	var out strings.Builder
	for _, query := range []string{
		"SELECT row_to_json(x)::text FROM (SELECT * FROM customers WHERE business_id = ? ORDER BY id) x",
		"SELECT row_to_json(x)::text FROM (SELECT * FROM vehicles WHERE business_id = ? ORDER BY id) x",
		"SELECT row_to_json(x)::text FROM (SELECT * FROM invoices WHERE business_id = ? ORDER BY id) x",
		"SELECT row_to_json(x)::text FROM (SELECT ii.* FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id WHERE i.business_id = ? ORDER BY ii.id) x",
		"SELECT row_to_json(x)::text FROM (SELECT * FROM payments WHERE business_id = ? ORDER BY id) x",
		"SELECT row_to_json(x)::text FROM (SELECT * FROM banks WHERE business_id = ? ORDER BY id) x",
		"SELECT row_to_json(x)::text FROM (SELECT * FROM expense_categories WHERE business_id = ? ORDER BY id) x",
		"SELECT row_to_json(x)::text FROM (SELECT * FROM expenses WHERE business_id = ? ORDER BY id) x",
		"SELECT row_to_json(x)::text FROM (SELECT id, expense_id, file_name, business_id FROM expense_attachments WHERE business_id = ? ORDER BY id) x",
		"SELECT row_to_json(x)::text FROM (SELECT * FROM settings WHERE business_id = ?) x",
		"SELECT row_to_json(x)::text FROM (SELECT u.id, u.name, u.email, u.password_hash, u.is_active, m.role, m.is_active AS member_active FROM users u JOIN business_memberships m ON m.user_id = u.id WHERE m.business_id = ? ORDER BY u.id) x",
	} {
		var rows []string
		if err := config.DB.Raw(query, businessID).Scan(&rows).Error; err != nil {
			t.Fatalf("snapshot: %v", err)
		}
		out.WriteString(strings.Join(rows, "\n"))
		out.WriteString("\n--\n")
	}
	return out.String()
}

func countRows(t *testing.T, table string, businessID uint) int64 {
	t.Helper()
	var n int64
	config.DB.Table(table).Where("business_id = ?", businessID).Count(&n)
	return n
}

// isolationCase is one attack from business A on a business route. path uses A's base path; {x} is filled with
// the id of B's record. want is the status A must get (404 hides that the record exists at all).
type isolationCase struct {
	method, route, path string
	body                func(a, b tenant) interface{}
	want                int
}

func fill(path string, a, b tenant) string {
	return strings.NewReplacer(
		"{base}", a.Base, "{a.customer}", a.Customer, "{a.expense}", a.Expense,
		"{customer}", b.Customer, "{vehicle}", b.Vehicle, "{invoice}", b.Invoice, "{payment}", b.Payment,
		"{bank}", b.Bank, "{category}", b.Category, "{expense}", b.Expense, "{attachment}", b.Attachment, "{staff}", b.Staff,
	).Replace(path)
}

func customerBody(a, _ tenant) interface{} {
	return map[string]interface{}{"name": "Hijack", "phone": "0509999999", "vehicles": []map[string]string{}}
}

func invoiceBody(a, b tenant) interface{} {
	customer, _ := strconv.Atoi(b.Customer)
	vehicle, _ := strconv.Atoi(b.Vehicle)
	return map[string]interface{}{"customer_id": customer, "vehicle_id": vehicle, "currency": a.Currency, "issue_date": dubaiToday(), "due_date": dubaiToday(),
		"items": []map[string]interface{}{{"description": "Hijack", "quantity": "1", "unit_price": "1", "discount_percent": "0", "tax_percent": "0"}}}
}

func expenseBody(a, b tenant) interface{} {
	category, _ := strconv.Atoi(b.Category)
	return map[string]interface{}{"expense_date": dubaiToday(), "category_id": category, "description": "Hijack", "amount": "1", "mode": "Cash"}
}

// attacks are the cross-business cases for every route that takes a record id, or a record id in the body.
var attacks = []isolationCase{
	{"GET", "/customer/:id", "{base}/customer/{customer}", nil, 404},
	{"PATCH", "/customer/:id/update", "{base}/customer/{customer}/update", customerBody, 404},
	{"DELETE", "/customer/:id/delete", "{base}/customer/{customer}/delete", nil, 404},
	{"GET", "/customer/:customer_id/vehicle", "{base}/customer/{customer}/vehicle", nil, 404},
	{"POST", "/customer/:customer_id/vehicle", "{base}/customer/{customer}/vehicle", func(a, b tenant) interface{} {
		return map[string]interface{}{"vehicles": []map[string]string{{"vehicle_number": "HIJACK 1"}}}
	}, 404},
	{"PATCH", "/customer/:customer_id/vehicle/:id/update", "{base}/customer/{customer}/vehicle/{vehicle}/update", func(a, b tenant) interface{} {
		return map[string]string{"vehicle_number": "HIJACK 2"}
	}, 404},
	{"PATCH", "/customer/:customer_id/vehicle/:id/update", "{base}/customer/{a.customer}/vehicle/{vehicle}/update", func(a, b tenant) interface{} {
		return map[string]string{"vehicle_number": "HIJACK 3"}
	}, 404},
	{"DELETE", "/customer/:customer_id/vehicle/:id/delete", "{base}/customer/{customer}/vehicle/{vehicle}/delete", nil, 404},
	{"DELETE", "/customer/:customer_id/vehicle/:id/delete", "{base}/customer/{a.customer}/vehicle/{vehicle}/delete", nil, 404},
	{"GET", "/invoice/:id", "{base}/invoice/{invoice}", nil, 404},
	{"PATCH", "/invoice/:id/update", "{base}/invoice/{invoice}/update", func(a, b tenant) interface{} {
		body := invoiceBody(a, b).(map[string]interface{})
		customer, _ := strconv.Atoi(a.Customer)
		body["customer_id"], body["vehicle_id"] = customer, nil
		return body
	}, 404},
	{"PATCH", "/invoice/:id/cancel", "{base}/invoice/{invoice}/cancel", nil, 404},
	{"PATCH", "/invoice/:id/close", "{base}/invoice/{invoice}/close", nil, 404},
	{"PATCH", "/invoice/:id/reopen", "{base}/invoice/{invoice}/reopen", nil, 404},
	{"DELETE", "/invoice/:id/delete", "{base}/invoice/{invoice}/delete", nil, 404},
	{"POST", "/invoice/:invoice_id/payment", "{base}/invoice/{invoice}/payment", func(a, b tenant) interface{} {
		return map[string]string{"amount": "1", "paid_on": dubaiToday(), "mode": "Cash"}
	}, 404},
	{"DELETE", "/payment/:id/delete", "{base}/payment/{payment}/delete", nil, 404},
	{"DELETE", "/bank/:id/delete", "{base}/bank/{bank}/delete", nil, 404},
	{"GET", "/expense/:id", "{base}/expense/{expense}", nil, 404},
	{"PATCH", "/expense/:id/update", "{base}/expense/{expense}/update", func(a, b tenant) interface{} {
		body := expenseBody(a, b).(map[string]interface{})
		var category int
		config.DB.Raw("SELECT id FROM expense_categories WHERE business_id = ? ORDER BY id LIMIT 1", a.ID).Scan(&category)
		body["category_id"] = category
		return body
	}, 404},
	{"DELETE", "/expense/:id/delete", "{base}/expense/{expense}/delete", nil, 404},
	{"GET", "/expense/:id/attachment/:attachment_id", "{base}/expense/{expense}/attachment/{attachment}", nil, 404},
	{"GET", "/expense/:id/attachment/:attachment_id", "{base}/expense/{a.expense}/attachment/{attachment}", nil, 404},
	{"PATCH", "/expense-category/:id/update", "{base}/expense-category/{category}/update", func(a, b tenant) interface{} {
		return map[string]interface{}{"name": "Hijack"}
	}, 404},
	{"DELETE", "/expense-category/:id/delete", "{base}/expense-category/{category}/delete", nil, 404},
	{"PATCH", "/staff/:id/update", "{base}/staff/{staff}/update", func(a, b tenant) interface{} {
		return map[string]interface{}{"name": "Hijack", "email": unique("hijack"), "phone": "0501234567", "is_active": false}
	}, 404},
	{"PATCH", "/staff/:id/reset-password", "{base}/staff/{staff}/reset-password", func(a, b tenant) interface{} {
		return map[string]string{"password": "Hijacked9x"}
	}, 404},
	{"DELETE", "/staff/:id/delete", "{base}/staff/{staff}/delete", nil, 404},
}

// creates are requests on A's own routes whose body points at B's records: they are refused and write nothing.
var creates = []isolationCase{
	{"POST", "/invoice", "{base}/invoice", invoiceBody, 0},
	{"POST", "/expense", "{base}/expense", expenseBody, 0},
	{"POST", "/invoice/:invoice_id/payment", "", nil, 0}, // bank of B: below
}

// readOnly are A's routes without record ids: their answers must not contain anything of B.
var readOnly = []struct{ method, route, path string }{
	{"GET", "/customer", "{base}/customer?limit=100"},
	{"GET", "/customer", "{base}/customer?search={marker}"},
	{"GET", "/customer/:customer_id/vehicle", "{base}/customer/{a.customer}/vehicle"},
	{"POST", "/vehicle/check", "{base}/vehicle/check"},
	{"GET", "/invoice", "{base}/invoice?limit=100"},
	{"GET", "/invoice", "{base}/invoice?search={marker}"},
	{"GET", "/bank", "{base}/bank"},
	{"GET", "/expense", "{base}/expense?limit=100"},
	{"GET", "/expense/summary", "{base}/expense/summary"},
	{"GET", "/expense-category", "{base}/expense-category"},
	{"GET", "/staff", "{base}/staff"},
	{"GET", "/dashboard", "{base}/dashboard"},
	{"GET", "/setting", "{base}/setting"},
	{"GET", "/session", "{base}/session"},
}

// selfOnly are routes that act on the signed-in user only; another business's user path is refused by the token check.
var selfOnly = []struct{ method, route string }{
	{"PATCH", "/password"},
	{"PATCH", "/setting/update"},
	{"POST", "/customer"},
	{"POST", "/bank"},
	{"POST", "/expense-category"},
	{"POST", "/staff"},
	{"GET", "/business/logo"},        // the signed-in user's own business; there is no id to swap
	{"GET", "/support-sessions"},     // the business's own history, scoped by the membership
	{"POST", "/support-session/end"}, // ends only the session of the token itself
}

func TestIsolationCoversEveryRoute(t *testing.T) {
	covered := map[string]bool{}
	for _, c := range attacks {
		covered[c.method+" "+c.route] = true
	}
	for _, c := range creates {
		covered[c.method+" "+c.route] = true
	}
	for _, c := range readOnly {
		covered[c.method+" "+c.route] = true
	}
	for _, c := range selfOnly {
		covered[c.method+" "+c.route] = true
	}
	for _, route := range server.Routes() {
		rest, ok := strings.CutPrefix(route.Path, "/api/v1/users/:user_id")
		if !ok {
			continue
		}
		if !covered[route.Method+" "+rest] {
			t.Errorf("%s %s has no isolation case in isolation_test.go", route.Method, route.Path)
		}
	}
}

func TestBusinessIsolation(t *testing.T) {
	a := newTenant(t, "A", "AED")
	b := newTenant(t, "B", "USD")
	before := snapshot(t, b.ID)

	// --- A's token on B's user paths is refused for every route (the token works only for its own user)
	for _, route := range server.Routes() {
		if !strings.HasPrefix(route.Path, "/api/v1/users/:user_id/") {
			continue
		}
		path := strings.Replace(route.Path, ":user_id", strconv.Itoa(int(b.AdminID)), 1)
		path = strings.NewReplacer(":customer_id", b.Customer, ":invoice_id", b.Invoice, ":attachment_id", b.Attachment, ":id", "1").Replace(path)
		if res := call(t, route.Method, path, a.Token, map[string]string{}); res.Status != http.StatusForbidden && res.Status != http.StatusUnauthorized {
			t.Errorf("A's token on B's path %s %s: %d", route.Method, path, res.Status)
		}
	}

	// --- A's own routes with B's record ids: not found, and nothing changes
	for _, c := range attacks {
		var body interface{} = map[string]string{}
		if c.body != nil {
			body = c.body(a, b)
		}
		path := fill(c.path, a, b)
		var status int
		if c.method == "PATCH" && strings.HasPrefix(c.route, "/expense/") {
			status = callMultipart(t, c.method, path, a.Token, body, nil).Status
		} else if c.method == "GET" && strings.Contains(c.route, "attachment") {
			status = download(t, path, a.Token).Code
		} else {
			status = call(t, c.method, path, a.Token, body).Status
		}
		if status != c.want {
			t.Errorf("%s %s with B's ids: got %d, want %d", c.method, path, status, c.want)
		}
	}

	// --- creates in A that point at B's records are refused and write nothing in either business
	counts := func() [4]int64 {
		return [4]int64{countRows(t, "invoices", a.ID), countRows(t, "expenses", a.ID), countRows(t, "payments", a.ID), countRows(t, "invoices", b.ID)}
	}
	start := counts()
	if res := call(t, "POST", a.Base+"/invoice", a.Token, invoiceBody(a, b)); res.Status < 400 {
		t.Errorf("invoice in A for B's customer: %d %v", res.Status, res.Body)
	}
	if res := call(t, "POST", a.Base+"/expense", a.Token, expenseBody(a, b)); res.Status < 400 {
		t.Errorf("expense in A with B's category: %d %v", res.Status, res.Body)
	}
	if res := call(t, "POST", a.Base+"/invoice/"+a.Invoice+"/payment", a.Token,
		map[string]string{"amount": "1", "paid_on": dubaiToday(), "mode": "Bank Transfer", "bank_name": b.BankName}); res.Status < 400 {
		t.Errorf("payment in A into B's bank: %d %v", res.Status, res.Body)
	}
	if after := counts(); after != start {
		t.Errorf("rows were written by refused requests: before %v, after %v", start, after)
	}

	// --- A's lists, totals and settings show nothing of B
	for _, c := range readOnly {
		path := strings.NewReplacer("{base}", a.Base, "{a.customer}", a.Customer, "{marker}", b.Marker).Replace(c.path)
		var body interface{}
		if c.method == "POST" {
			body = map[string]interface{}{"numbers": []string{b.Plate}}
		}
		res := call(t, c.method, path, a.Token, body)
		raw, _ := json.Marshal(res.Body)
		if res.Status != 200 {
			t.Errorf("%s %s: %d %s", c.method, path, res.Status, raw)
		}
		if strings.Contains(string(raw), b.Marker) || strings.Contains(string(raw), b.BankName) {
			t.Errorf("%s %s shows business B's data: %s", c.method, path, raw)
		}
	}
	// B's plate is free in A (vehicle numbers are unique per business)
	if res := call(t, "POST", a.Base+"/vehicle/check", a.Token, map[string]interface{}{"numbers": []string{b.Plate}}); res.Status != 200 ||
		strings.Contains(fmt.Sprint(res.Body), "vehicle_number") {
		t.Errorf("B's plate reported as taken in A: %d %v", res.Status, res.Body)
	}
	// A's dashboard totals are A's invoice only (105 billed, 40 received)
	totals := data(call(t, "GET", a.Base+"/dashboard", a.Token, nil))["totals"].(map[string]interface{})
	if totals["total_billed"].(float64) != 105 || totals["received"].(float64) != 40 || totals["invoice_count"].(float64) != 1 {
		t.Errorf("A's dashboard totals include another business: %v", totals)
	}
	// A's settings change changes only A
	if res := call(t, "PATCH", a.Base+"/setting/update", a.Token, map[string]interface{}{"company_name": "Renamed " + a.Marker, "invoice_prefix": "ISOA"}); res.Status != 200 {
		t.Errorf("A settings update: %d %v", res.Status, res.Body)
	}

	// --- B is exactly as it was
	if after := snapshot(t, b.ID); after != before {
		t.Errorf("business B changed during A's requests:\nbefore:\n%s\nafter:\n%s", before, after)
	}
	// and B still works normally with its own token
	if res := call(t, "GET", b.Base+"/invoice/"+b.Invoice, b.Token, nil); res.Status != 200 || data(res)["notes"] != b.Marker {
		t.Errorf("B reading its own invoice: %d %v", res.Status, res.Body)
	}
}

func TestBusinessCurrency(t *testing.T) {
	b := newTenant(t, "C", "USD")
	invoice := data(call(t, "GET", b.Base+"/invoice/"+b.Invoice, b.Token, nil))
	if invoice["currency"] != "USD" {
		t.Errorf("invoice currency %v, want USD", invoice["currency"])
	}
	body := invoiceBody(b, b).(map[string]interface{})
	body["currency"] = "AED"
	if res := call(t, "POST", b.Base+"/invoice", b.Token, body); res.Status != 400 || !strings.Contains(fmt.Sprint(res.Body["error"]), "USD") {
		t.Errorf("AED invoice in a USD business: %d %v", res.Status, res.Body)
	}
	body["currency"] = ""
	res := call(t, "POST", b.Base+"/invoice", b.Token, body)
	if res.Status != 200 || data(res)["currency"] != "USD" {
		t.Errorf("invoice without currency: %d %v", res.Status, res.Body)
	}
	var expenseCurrency string
	config.DB.Raw("SELECT currency FROM expenses WHERE id = ?", b.Expense).Scan(&expenseCurrency)
	if expenseCurrency != "USD" {
		t.Errorf("expense currency %q, want USD", expenseCurrency)
	}
	dash := data(call(t, "GET", b.Base+"/dashboard", b.Token, nil))
	if dash["currency"] != "USD" {
		t.Errorf("dashboard currency %v", dash["currency"])
	}
}

// Invoice numbers are counted per business: two businesses numbering at the same time each get their own unbroken
// sequence, and the same number may exist in both.
func TestInvoiceNumbersPerBusiness(t *testing.T) {
	tenants := []tenant{newTenant(t, "N1", "AED"), newTenant(t, "N2", "AED")}
	var wg sync.WaitGroup
	for _, tn := range tenants {
		for i := 0; i < 5; i++ {
			wg.Add(1)
			go func(tn tenant) {
				defer wg.Done()
				body := invoiceBody(tn, tn)
				if res := call(t, "POST", tn.Base+"/invoice", tn.Token, body); res.Status != 200 {
					t.Errorf("parallel invoice: %d %v", res.Status, res.Body)
				}
			}(tn)
		}
	}
	wg.Wait()
	year := time.Now().In(time.FixedZone("Dubai", 4*3600)).Year()
	for _, tn := range tenants {
		var numbers []string
		config.DB.Raw("SELECT invoice_number FROM invoices WHERE business_id = ? ORDER BY invoice_number", tn.ID).Scan(&numbers)
		want := []string{}
		for n := 1; n <= 6; n++ {
			want = append(want, fmt.Sprintf("INV-%d-%04d", year, n))
		}
		if strings.Join(numbers, ",") != strings.Join(want, ",") {
			t.Errorf("business %d numbers %v, want %v", tn.ID, numbers, want)
		}
	}
}

// A suspended or archived business keeps its data, but its users cannot sign in and open sessions stop at once.
func TestInactiveBusinessIsBlocked(t *testing.T) {
	tn := newTenant(t, "S", "AED")
	var email string
	config.DB.Raw("SELECT email FROM users WHERE id = ?", tn.AdminID).Scan(&email)
	for status, message := range map[string]string{"suspended": "suspended", "archived": "closed"} {
		config.DB.Exec("UPDATE businesses SET status = ? WHERE id = ?", status, tn.ID)
		if res := call(t, "GET", tn.Base+"/session", tn.Token, nil); res.Status != http.StatusUnauthorized {
			t.Errorf("%s: open session got %d", status, res.Status)
		}
		res := call(t, "POST", "/api/v1/login", "", map[string]string{"email": email, "password": "adminPass123"})
		if res.Status != http.StatusForbidden || !strings.Contains(fmt.Sprint(res.Body["error"]), message) {
			t.Errorf("%s: sign-in got %d %v", status, res.Status, res.Body)
		}
	}
	config.DB.Exec("UPDATE businesses SET status = 'active' WHERE id = ?", tn.ID)
	if res := call(t, "GET", tn.Base+"/invoice/"+tn.Invoice, tn.Token, nil); res.Status != 200 {
		t.Errorf("after reactivation: %d (the data must be untouched)", res.Status)
	}
	// a user whose membership is turned off cannot use the app, even with a valid token
	config.DB.Exec("UPDATE business_memberships SET is_active = false WHERE user_id = ?", tn.AdminID)
	if res := call(t, "GET", tn.Base+"/session", tn.Token, nil); res.Status != http.StatusUnauthorized {
		t.Errorf("inactive membership: %d", res.Status)
	}
	config.DB.Exec("UPDATE business_memberships SET is_active = true WHERE user_id = ?", tn.AdminID)
}
