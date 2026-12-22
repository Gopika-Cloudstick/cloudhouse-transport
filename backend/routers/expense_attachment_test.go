package routers_test

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

var attachmentPDF = []byte("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF")

// callMultipart sends an expense with files, the way the expense form does when files are attached.
func callMultipart(t *testing.T, method, path, token string, payload interface{}, files map[string][]byte) result {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	data, _ := json.Marshal(payload)
	_ = writer.WriteField("payload", string(data))
	for name, content := range files {
		part, _ := writer.CreateFormFile("files", name)
		_, _ = part.Write(content)
	}
	_ = writer.Close()
	req := httptest.NewRequest(method, path, &body)
	req.Header.Set("Content-Type", writer.FormDataContentType())
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()
	server.ServeHTTP(rec, req)
	out := result{Status: rec.Code}
	_ = json.Unmarshal(rec.Body.Bytes(), &out.Body)
	return out
}

func download(t *testing.T, path, token string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest("GET", path, nil)
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()
	server.ServeHTTP(rec, req)
	return rec
}

func attachmentIDs(res result) []int {
	ids := []int{}
	list, _ := data(res)["attachments"].([]interface{})
	for _, item := range list {
		ids = append(ids, int(item.(map[string]interface{})["id"].(float64)))
	}
	return ids
}

func TestExpenseAttachments(t *testing.T) {
	adminID, token := createAdmin(t)
	base := "/api/v1/users/" + strconv.Itoa(int(adminID)) + "/expense"
	var category models.ExpenseCategory
	if err := config.DB.Where("business_id = 1 AND is_active = true").First(&category).Error; err != nil {
		t.Fatal(err)
	}
	today := time.Now().In(time.FixedZone("Dubai", 4*3600)).Format("2006-01-02")
	expense := map[string]interface{}{"expense_date": today, "category_id": category.ID, "description": "Tyre with bill", "amount": "300", "mode": "Cash"}

	// --- an expense and its files are saved together
	res := callMultipart(t, "POST", base, token, expense, map[string][]byte{"bill.pdf": attachmentPDF})
	if res.Status != 200 {
		t.Fatalf("create with file: %d %v", res.Status, res.Body)
	}
	id := strconv.Itoa(int(data(res)["id"].(float64)))
	ids := attachmentIDs(res)
	if len(ids) != 1 || data(res)["attachment_count"].(float64) != 1 {
		t.Fatalf("expected 1 attachment: %v", res.Body)
	}

	// --- a bad file saves nothing
	var before int64
	config.DB.Model(&models.Expense{}).Count(&before)
	if res := callMultipart(t, "POST", base, token, expense, map[string][]byte{"bill.pdf": []byte("<html></html>")}); res.Status != 400 {
		t.Errorf("html upload: %d", res.Status)
	}
	var after int64
	config.DB.Model(&models.Expense{}).Count(&after)
	if after != before {
		t.Error("a rejected upload must not add the expense")
	}

	// --- download returns the same bytes with the stored type and name
	rec := download(t, base+"/"+id+"/attachment/"+strconv.Itoa(ids[0])+"?download=1", token)
	if rec.Code != 200 || !bytes.Equal(rec.Body.Bytes(), attachmentPDF) || rec.Header().Get("Content-Type") != "application/pdf" ||
		rec.Header().Get("Content-Disposition") != `attachment; filename=bill.pdf` || rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Errorf("download: %d %v", rec.Code, rec.Header())
	}

	// --- another user's token cannot download it
	_, otherToken := createAdmin(t)
	if rec := download(t, "/api/v1/users/"+strconv.Itoa(int(adminID))+"/expense/"+id+"/attachment/"+strconv.Itoa(ids[0]), otherToken); rec.Code != http.StatusForbidden {
		t.Errorf("download with another user's token on this user's path: %d", rec.Code)
	}

	// --- an attachment id from another expense is not found
	res2 := callMultipart(t, "POST", base, token, expense, map[string][]byte{"other.pdf": attachmentPDF})
	otherAttachment := strconv.Itoa(attachmentIDs(res2)[0])
	if rec := download(t, base+"/"+id+"/attachment/"+otherAttachment, token); rec.Code != http.StatusNotFound {
		t.Errorf("attachment of another expense: %d", rec.Code)
	}

	// --- update: add up to 5 in all, the 6th is refused and nothing in that update is saved
	files := map[string][]byte{"a.pdf": attachmentPDF, "b.pdf": attachmentPDF, "c.pdf": attachmentPDF, "d.pdf": attachmentPDF}
	if res := callMultipart(t, "PATCH", base+"/"+id+"/update", token, expense, files); res.Status != 200 || len(attachmentIDs(res)) != 5 {
		t.Fatalf("add 4 more: %d %v", res.Status, res.Body)
	}
	expense["description"] = "should not be saved"
	if res := callMultipart(t, "PATCH", base+"/"+id+"/update", token, expense, map[string][]byte{"f.pdf": attachmentPDF}); res.Status != 400 {
		t.Errorf("6th file: %d %v", res.Status, res.Body)
	}
	res = call(t, "GET", base+"/"+id, token, nil)
	if data(res)["description"] != "Tyre with bill" || len(attachmentIDs(res)) != 5 {
		t.Errorf("refused update changed the expense: %v", data(res))
	}

	// --- remove one and add one in the same save (plain JSON update can remove too)
	expense["description"] = "Tyre with bill"
	expense["remove_attachment_ids"] = []int{ids[0]}
	if res := callMultipart(t, "PATCH", base+"/"+id+"/update", token, expense, map[string][]byte{"f.pdf": attachmentPDF}); res.Status != 200 || len(attachmentIDs(res)) != 5 {
		t.Errorf("swap a file: %d %v", res.Status, res.Body)
	}
	expense["remove_attachment_ids"] = attachmentIDs(call(t, "GET", base+"/"+id, token, nil))
	if res := call(t, "PATCH", base+"/"+id+"/update", token, expense); res.Status != 200 || len(attachmentIDs(res)) != 0 {
		t.Errorf("remove all with JSON: %d %v", res.Status, res.Body)
	}

	// --- deleting an expense deletes its files
	res2ID := strconv.Itoa(int(data(res2)["id"].(float64)))
	if res := call(t, "DELETE", base+"/"+res2ID+"/delete", token, nil); res.Status != 200 {
		t.Fatalf("delete: %d", res.Status)
	}
	var left int64
	config.DB.Model(&models.ExpenseAttachment{}).Where("expense_id = ?", res2ID).Count(&left)
	if left != 0 {
		t.Errorf("attachments left after delete: %d", left)
	}
}
