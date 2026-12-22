package routers_test

import (
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// Cases around expenses and staff that depend on other records: a deleted bank, files added by a colleague, stored times.
func TestExpenseAndStaffEdgeCases(t *testing.T) {
	adminID, adminToken := createAdmin(t)
	admin := "/api/v1/users/" + strconv.Itoa(int(adminID))
	var category models.ExpenseCategory
	if err := config.DB.Where("business_id = 1 AND is_active = true").First(&category).Error; err != nil {
		t.Fatal(err)
	}
	today := time.Now().In(time.FixedZone("Dubai", 4*3600)).Format("2006-01-02")

	staffEmail := unique("edge")
	res := call(t, "POST", admin+"/staff", adminToken, map[string]interface{}{"name": "Edge Staff", "email": staffEmail, "phone": "0501234567"})
	if res.Status != 200 {
		t.Fatalf("create staff: %d %v", res.Status, res.Body)
	}
	staffID := strconv.Itoa(int(data(res)["staff"].(map[string]interface{})["id"].(float64)))
	staffPassword := data(res)["password"].(string)
	staff := "/api/v1/users/" + staffID
	res = call(t, "POST", "/api/v1/login", "", map[string]string{"email": staffEmail, "password": staffPassword})
	staffToken := data(res)["token"].(string)

	// --- an expense keeps its bank after the bank is deleted from the list, and can still be edited
	bankName := "Edge Bank " + strconv.FormatInt(time.Now().UnixNano(), 10)
	res = call(t, "POST", admin+"/bank", adminToken, map[string]string{"name": bankName})
	if res.Status != 200 {
		t.Fatalf("create bank: %d %v", res.Status, res.Body)
	}
	bankID := strconv.Itoa(int(data(res)["id"].(float64)))
	marker := "edge" + strconv.FormatInt(time.Now().UnixNano(), 10)
	expense := map[string]interface{}{"expense_date": today, "category_id": category.ID, "description": marker + " 50% off", "amount": "20", "mode": "Card", "bank_name": bankName}
	res = call(t, "POST", admin+"/expense", adminToken, expense)
	if res.Status != 200 {
		t.Fatalf("create expense: %d %v", res.Status, res.Body)
	}
	expensePath := "/expense/" + strconv.Itoa(int(data(res)["id"].(float64)))

	// --- times are sent in UTC whatever the time zone of the server and the database
	created, err := time.Parse(time.RFC3339, data(res)["created_at"].(string))
	if err != nil || time.Since(created).Abs() > time.Minute {
		t.Errorf("created_at %v is not the current time (%v)", data(res)["created_at"], time.Now().UTC())
	}

	if res := call(t, "DELETE", admin+"/bank/"+bankID+"/delete", adminToken, nil); res.Status != 200 {
		t.Fatalf("delete bank: %d", res.Status)
	}
	expense["amount"] = "21"
	res = call(t, "PATCH", admin+expensePath+"/update", adminToken, expense)
	if res.Status != 200 || data(res)["bank_name"] != bankName {
		t.Errorf("editing an expense whose bank was deleted: %d %v", res.Status, res.Body)
	} else if updated, err := time.Parse(time.RFC3339, data(res)["updated_at"].(string)); err != nil || time.Since(updated).Abs() > time.Minute {
		t.Errorf("updated_at %v is not the current time", data(res)["updated_at"])
	}
	if res := call(t, "POST", admin+"/expense", adminToken, expense); res.Status != 400 {
		t.Errorf("a deleted bank on a new expense: %d, want 400", res.Status)
	}

	// --- % and _ in a search are plain characters, not wildcards
	for search, want := range map[string]float64{marker + " 50% off": 1, marker + "%off": 0, marker + "_50": 0} {
		res := call(t, "GET", admin+"/expense?search="+url.QueryEscape(search), adminToken, nil)
		if total := res.Body["message"].(map[string]interface{})["total"]; total != want {
			t.Errorf("search %q: %v results, want %v", search, total, want)
		}
	}

	// --- staff cannot touch a colleague's expense, not even to attach a file
	if res := callMultipart(t, "PATCH", staff+expensePath+"/update", staffToken, expense, map[string][]byte{"bill.pdf": attachmentPDF}); res.Status != http.StatusNotFound {
		t.Fatalf("staff attaching a file to the admin's expense: %d %v, want 404", res.Status, res.Body)
	}
	// a staff member whose only record is a file on a colleague's expense (possible before staff were limited to their
	// own expenses) cannot be deleted, and is told why
	var expenseID uint
	config.DB.Raw("SELECT id FROM expenses WHERE id = ?", strings.TrimPrefix(expensePath, "/expense/")).Scan(&expenseID)
	if err := config.DB.Exec(`INSERT INTO expense_attachments (business_id, expense_id, file_name, content_type, size_bytes, data, uploaded_by, created_at)
		VALUES (1, ?, 'bill.pdf', 'application/pdf', ?, ?, ?, now())`, expenseID, len(attachmentPDF), attachmentPDF, staffID).Error; err != nil {
		t.Fatalf("insert legacy attachment: %v", err)
	}
	if res := call(t, "DELETE", admin+"/staff/"+staffID+"/delete", adminToken, nil); res.Status != http.StatusConflict {
		t.Errorf("deleting staff who attached a file: %d %v, want 409", res.Status, res.Body)
	}

	// --- staff cannot use the staff routes at all, their own row included (their password changes with the current one)
	if res := call(t, "PATCH", staff+"/staff/"+staffID+"/reset-password", staffToken, map[string]string{"password": "Another2pass"}); res.Status != http.StatusForbidden {
		t.Errorf("staff resetting their own password: %d, want 403", res.Status)
	}
	if res := call(t, "PATCH", admin+"/staff/"+strconv.Itoa(int(adminID))+"/reset-password", adminToken, map[string]string{"password": "Another2pass"}); res.Status != http.StatusNotFound {
		t.Errorf("admin resetting their own password through the staff route: %d, want 404", res.Status)
	}
}
