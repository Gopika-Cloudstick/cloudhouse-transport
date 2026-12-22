package routers_test

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"cloudhouse-transport/config"
	"cloudhouse-transport/controllers"
	"cloudhouse-transport/models"
)

const exportReason = "Customer asked for a copy of their data"

// useExportDir points the export folder at a fresh temporary folder for one test.
func useExportDir(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	previous := controllers.ExportDir
	controllers.ExportDir = dir
	t.Cleanup(func() { controllers.ExportDir = previous })
	return dir
}

func businessPath(id uint) string { return platform + "/businesses/" + strconv.Itoa(int(id)) }

// fetch makes a request and returns the raw response (for downloads).
func fetch(t *testing.T, method, path, token string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, nil)
	req.RemoteAddr = "10.250.0.1:1234"
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	server.ServeHTTP(rec, req)
	return rec
}

// exportOf requests an export of the business and lets the worker build it.
func exportOf(t *testing.T, token string, businessID uint) models.BusinessExport {
	t.Helper()
	res := call(t, "POST", businessPath(businessID)+"/export", token, map[string]string{"reason": exportReason})
	if res.Status != 202 {
		t.Fatalf("request export: %d %v", res.Status, res.Body)
	}
	if failures := controllers.RunMaintenance(time.Now().UTC()); len(failures) > 0 {
		t.Fatalf("maintenance: %v", failures)
	}
	var export models.BusinessExport
	config.DB.First(&export, uint(data(res)["id"].(float64)))
	if export.Status != models.ExportCompleted {
		t.Fatalf("export not completed: %s %s", export.Status, export.Error)
	}
	return export
}

func downloadPath(id uint) string {
	return platform + "/exports/" + strconv.Itoa(int(id)) + "/download"
}

// readZip opens a downloaded archive as path → contents.
func readZip(t *testing.T, body []byte) map[string][]byte {
	t.Helper()
	reader, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
	if err != nil {
		t.Fatalf("not a zip archive: %v", err)
	}
	files := map[string][]byte{}
	for _, file := range reader.File {
		if strings.Contains(file.Name, "..") || strings.HasPrefix(file.Name, "/") {
			t.Fatalf("unsafe path in archive: %s", file.Name)
		}
		r, _ := file.Open()
		files[file.Name], _ = io.ReadAll(r)
		r.Close()
	}
	return files
}

func jsonRows(t *testing.T, files map[string][]byte, table string) []map[string]interface{} {
	t.Helper()
	var rows []map[string]interface{}
	if err := json.Unmarshal(files["data/"+table+".json"], &rows); err != nil {
		t.Fatalf("%s.json: %v", table, err)
	}
	return rows
}

func TestBusinessExport(t *testing.T) {
	dir := useExportDir(t)
	token := platformLogin(t)
	a := newTenant(t, "EXA", "AED")
	b := newTenant(t, "EXB", "AED")
	logo := pngBytes(t, 300)
	config.DB.Exec("UPDATE businesses SET logo = ?, logo_type = 'image/png' WHERE id = ?", logo, a.ID)

	// asking: a reason, a known business, one at a time; only platform admins
	if res := call(t, "POST", businessPath(a.ID)+"/export", token, map[string]string{"reason": ""}); res.Status != 400 {
		t.Fatalf("export without a reason: %d", res.Status)
	}
	if res := call(t, "POST", platform+"/businesses/99999999/export", token, map[string]string{"reason": exportReason}); res.Status != 404 {
		t.Fatalf("export of an unknown business: %d", res.Status)
	}
	if res := call(t, "POST", businessPath(a.ID)+"/export", a.Token, map[string]string{"reason": exportReason}); res.Status != 401 {
		t.Fatalf("a business token asked for an export: %d", res.Status)
	}
	res := call(t, "POST", businessPath(a.ID)+"/export", token, map[string]string{"reason": exportReason})
	if res.Status != 202 || data(res)["status"] != "pending" {
		t.Fatalf("request export: %d %v", res.Status, res.Body)
	}
	exportID := uint(data(res)["id"].(float64))
	if again := call(t, "POST", businessPath(a.ID)+"/export", token, map[string]string{"reason": exportReason}); again.Status != 409 {
		t.Fatalf("a second export while one is pending: %d", again.Status)
	}
	if rec := fetch(t, "GET", downloadPath(exportID), token); rec.Code != 410 {
		t.Fatalf("download before the export is ready: %d", rec.Code)
	}

	// the worker builds it
	if failures := controllers.RunMaintenance(time.Now().UTC()); len(failures) > 0 {
		t.Fatalf("maintenance: %v", failures)
	}
	list := call(t, "GET", businessPath(a.ID)+"/exports", token, nil)
	rows, _ := list.Body["data"].([]interface{})
	if len(rows) == 0 {
		t.Fatalf("export list: %v", list.Body)
	}
	listed := rows[0].(map[string]interface{})
	if listed["status"] != "completed" || listed["sha256"] == "" {
		t.Fatalf("export after the worker ran: %v", listed)
	}
	if _, leaked := listed["file_name"]; leaked {
		t.Fatal("the export list shows where the file is stored")
	}
	var stored models.BusinessExport
	config.DB.First(&stored, exportID)
	if _, err := os.Stat(filepath.Join(dir, stored.FileName)); err != nil {
		t.Fatalf("export file: %v", err)
	}

	// downloads: platform admins only, through the API
	if rec := fetch(t, "GET", downloadPath(exportID), a.Token); rec.Code != 401 {
		t.Fatalf("a business token downloaded an export: %d", rec.Code)
	}
	if rec := fetch(t, "GET", downloadPath(exportID), ""); rec.Code != 401 {
		t.Fatalf("download without signing in: %d", rec.Code)
	}
	rec := fetch(t, "GET", downloadPath(exportID), token)
	if rec.Code != 200 || rec.Header().Get("Content-Type") != "application/zip" || rec.Header().Get("Cache-Control") != "no-store" ||
		!strings.Contains(rec.Header().Get("Content-Disposition"), "attachment") {
		t.Fatalf("download: %d %v", rec.Code, rec.Header())
	}
	body := rec.Body.Bytes()
	sum := sha256.Sum256(body)
	if hex.EncodeToString(sum[:]) != stored.SHA256 || int64(len(body)) != stored.SizeBytes {
		t.Fatal("the downloaded archive does not match its recorded checksum and size")
	}
	files := readZip(t, body)

	// complete: every kind of record, relationships kept by id, files included
	var manifest map[string]interface{}
	if err := json.Unmarshal(files["manifest.json"], &manifest); err != nil || manifest["format"] != "cloudhouse-transport-business-export" {
		t.Fatalf("manifest: %v %v", err, manifest)
	}
	for _, table := range []string{"business", "settings", "modules", "staff", "customers", "vehicles", "banks", "invoices", "invoice_items",
		"invoice_deductions", "payments", "expense_categories", "expenses", "expense_attachments", "support_sessions", "audit_log"} {
		if _, ok := files["data/"+table+".json"]; !ok {
			t.Errorf("missing data/%s.json", table)
		}
		if _, ok := files["csv/"+table+".csv"]; !ok {
			t.Errorf("missing csv/%s.csv", table)
		}
	}
	idIn := func(table, want string) bool {
		for _, row := range jsonRows(t, files, table) {
			if strconv.Itoa(int(row["id"].(float64))) == want {
				return true
			}
		}
		return false
	}
	for table, id := range map[string]string{"customers": a.Customer, "vehicles": a.Vehicle, "invoices": a.Invoice, "payments": a.Payment,
		"banks": a.Bank, "expenses": a.Expense, "expense_attachments": a.Attachment} {
		if !idIn(table, id) {
			t.Errorf("%s %s is not in the export", table, id)
		}
	}
	items := jsonRows(t, files, "invoice_items")
	if len(items) == 0 || strconv.Itoa(int(items[0]["invoice_id"].(float64))) != a.Invoice {
		t.Errorf("invoice items lost their invoice: %v", items)
	}
	if got := files[fmt.Sprintf("files/attachments/%s-bill.pdf", a.Attachment)]; !bytes.Equal(got, attachmentPDF) {
		t.Errorf("attachment file: %q", got)
	}
	if !bytes.Equal(files["files/logo.png"], logo) {
		t.Error("logo file missing or different")
	}
	staff := jsonRows(t, files, "staff")
	if len(staff) != 2 {
		t.Errorf("staff: %v", staff)
	}
	// private: no passwords or secrets, no network details
	for path, content := range files {
		text := strings.ToLower(string(content))
		for _, secret := range []string{"password_hash", "$2a$", "code_hash", "user_agent", "\"ip\""} {
			if strings.Contains(text, secret) {
				t.Errorf("%s contains %q", path, secret)
			}
		}
	}
	// isolated: nothing of business B
	for path, content := range files {
		if bytes.Contains(content, []byte(b.Marker)) || bytes.Contains(content, []byte(b.BankName)) {
			t.Errorf("%s contains data of another business", path)
		}
	}
	if idIn("customers", b.Customer) || idIn("invoices", b.Invoice) {
		t.Error("the export has records of another business")
	}

	// downloads are recorded, and the archive is audited from request to download
	config.DB.First(&stored, exportID)
	if stored.DownloadedAt == nil || stored.DownloadCount != 1 {
		t.Fatalf("download not recorded: %+v", stored)
	}
	actions := auditActions(t, a.ID)
	for _, want := range []string{"business.export_request", "business.export_completed", "business.export_download"} {
		if !contains(actions, want) {
			t.Errorf("audit is missing %s: %v", want, actions)
		}
	}

	// unrelated files in the folder are left alone; leftovers of ours are removed once old enough
	orphan := filepath.Join(dir, "export-999999-0123456789abcdef0123456789abcdef.zip")
	partial := filepath.Join(dir, "export-999998-0123456789abcdef0123456789abcdef.zip.part")
	other := filepath.Join(dir, "notes.txt")
	for _, path := range []string{orphan, partial, other} {
		os.WriteFile(path, []byte("x"), 0o600)
	}
	controllers.RunMaintenance(time.Now().UTC())
	if _, err := os.Stat(orphan); err != nil {
		t.Fatal("a new file was swept while a build could still be finishing it")
	}
	controllers.RunMaintenance(time.Now().UTC().Add(time.Hour))
	if _, err := os.Stat(orphan); !os.IsNotExist(err) {
		t.Error("an export file nothing refers to was not removed")
	}
	if _, err := os.Stat(partial); !os.IsNotExist(err) {
		t.Error("a partial export file was not removed")
	}
	if _, err := os.Stat(other); err != nil {
		t.Error("an unrelated file in the export folder was removed")
	}

	// expiry: the file goes, the row stays as evidence, downloads stop
	controllers.RunMaintenance(time.Now().UTC().Add(8 * 24 * time.Hour))
	config.DB.First(&stored, exportID)
	if stored.Status != models.ExportExpired {
		t.Fatalf("export after its expiry: %s", stored.Status)
	}
	if _, err := os.Stat(filepath.Join(dir, stored.FileName)); !os.IsNotExist(err) {
		t.Error("expired export file was not removed")
	}
	if rec := fetch(t, "GET", downloadPath(exportID), token); rec.Code != 410 {
		t.Fatalf("download of an expired export: %d", rec.Code)
	}
	if !contains(auditActions(t, a.ID), "business.export_expired") {
		t.Error("expiry not audited")
	}
}

func TestExportFailureIsRetriedThenRecorded(t *testing.T) {
	dir := useExportDir(t)
	token := platformLogin(t)
	businessID, _, _, _ := provision(t, token, nil)
	// a file where the folder should be: every build fails
	blocked := filepath.Join(dir, "blocked")
	os.WriteFile(blocked, []byte("x"), 0o600)
	controllers.ExportDir = blocked
	res := call(t, "POST", businessPath(businessID)+"/export", token, map[string]string{"reason": exportReason})
	if res.Status != 202 {
		t.Fatalf("request export: %d", res.Status)
	}
	controllers.RunMaintenance(time.Now().UTC())
	var export models.BusinessExport
	config.DB.First(&export, uint(data(res)["id"].(float64)))
	if export.Status != models.ExportFailed || export.Attempts != 3 || export.Error == "" {
		t.Fatalf("failed export: %+v", export)
	}
	if strings.Contains(export.Error, dir) {
		t.Error("the error shown to admins reveals the server's folders")
	}
	if !contains(auditActions(t, businessID), "business.export_failed") {
		t.Error("failure not audited")
	}
	// a new export can be asked for once the failed one is finished with
	controllers.ExportDir = dir
	exportOf(t, token, businessID)
}

func TestBusinessDeletion(t *testing.T) {
	dir := useExportDir(t)
	token := platformLogin(t)
	a := newTenant(t, "DELA", "AED")
	b := newTenant(t, "DELB", "AED")
	var aName, aCode string
	config.DB.Raw("SELECT name FROM businesses WHERE id = ?", a.ID).Scan(&aName)
	config.DB.Raw("SELECT code FROM businesses WHERE id = ?", a.ID).Scan(&aCode)
	// a support session in A, to check what the purge leaves of it
	sessionID, _ := supportSession(t, token, a.ID, map[string]interface{}{"reason": readReason})
	bBefore := snapshot(t, b.ID)
	var aUsers []uint
	config.DB.Raw("SELECT user_id FROM business_memberships WHERE business_id = ?", a.ID).Scan(&aUsers)
	request := func(body map[string]string) result {
		return call(t, "POST", businessPath(a.ID)+"/deletion", token, body)
	}
	good := map[string]string{"reason": "Business closed, contract ended", "password": platformPassword, "confirm_code": aCode}

	// only an archived business, with an export, and with the admin's password and the typed code
	if res := request(good); res.Status != 409 {
		t.Fatalf("deletion of an active business: %d %v", res.Status, res.Body)
	}
	if res := call(t, "POST", businessPath(a.ID)+"/archive", token, map[string]string{"reason": "Closing the account"}); res.Status != 200 {
		t.Fatalf("archive: %d", res.Status)
	}
	if res := request(good); res.Status != 409 || !strings.Contains(fmt.Sprint(res.Body["error"]), "Export") {
		t.Fatalf("deletion without an export: %d %v", res.Status, res.Body)
	}
	export := exportOf(t, token, a.ID)
	for name, body := range map[string]map[string]string{
		"no reason":      {"reason": "", "password": platformPassword, "confirm_code": aCode},
		"wrong code":     {"reason": good["reason"], "password": platformPassword, "confirm_code": "something-else"},
		"no code":        {"reason": good["reason"], "password": platformPassword},
		"wrong password": {"reason": good["reason"], "password": "not-my-password", "confirm_code": aCode},
	} {
		res := request(body)
		want := 400
		if name == "wrong password" {
			want = 403
		}
		if res.Status != want {
			t.Errorf("%s: %d %v", name, res.Status, res.Body)
		}
	}
	if res := call(t, "POST", businessPath(a.ID)+"/deletion", a.Token, good); res.Status != 401 {
		t.Fatalf("a business token asked for deletion: %d", res.Status)
	}

	// scheduled: 30 days ahead, shown as pending deletion, cannot be restored or confirmed yet
	res := request(good)
	if res.Status != 200 || data(res)["status"] != "scheduled" {
		t.Fatalf("request deletion: %d %v", res.Status, res.Body)
	}
	deletionID := uint(data(res)["id"].(float64))
	purgeAfter, _ := time.Parse(time.RFC3339Nano, data(res)["purge_after"].(string))
	if wait := time.Until(purgeAfter); wait < 29*24*time.Hour || wait > 31*24*time.Hour {
		t.Fatalf("waiting period: %v", wait)
	}
	if again := request(good); again.Status != 409 {
		t.Fatalf("a second deletion request: %d", again.Status)
	}
	pending := call(t, "GET", platform+"/businesses?status=pending_deletion", token, nil)
	found := false
	for _, row := range data(pending)["rows"].([]interface{}) {
		found = found || uint(row.(map[string]interface{})["id"].(float64)) == a.ID
	}
	if !found {
		t.Fatal("the business is not listed as pending deletion")
	}
	if res := call(t, "POST", businessPath(a.ID)+"/restore", token, map[string]string{"reason": "Changed our mind"}); res.Status != 409 {
		t.Fatalf("restore while deletion is scheduled: %d", res.Status)
	}
	confirm := func(password string) result {
		return call(t, "POST", businessPath(a.ID)+"/deletion/confirm", token, map[string]string{"password": password, "confirm_code": aCode})
	}
	if res := confirm(platformPassword); res.Status != 409 || !strings.Contains(fmt.Sprint(res.Body["error"]), "waiting period") {
		t.Fatalf("confirm before the waiting period is over: %d %v", res.Status, res.Body)
	}

	// cancelling puts everything back as it was (still archived)
	if res := call(t, "POST", businessPath(a.ID)+"/deletion/cancel", token, map[string]string{"reason": "Owner wants to come back"}); res.Status != 200 {
		t.Fatalf("cancel: %d %v", res.Status, res.Body)
	}
	var business models.Business
	config.DB.Omit("logo").First(&business, a.ID)
	if business.DeletionRequestedAt != nil || business.PurgeAfter != nil || business.Status != models.BusinessArchived {
		t.Fatalf("business after cancelling: %+v", business)
	}
	if res := call(t, "POST", businessPath(a.ID)+"/deletion/cancel", token, map[string]string{"reason": "Owner wants to come back"}); res.Status != 409 {
		t.Fatalf("cancel twice: %d", res.Status)
	}

	// scheduled again, and the waiting period passes
	res = request(good)
	if res.Status != 200 {
		t.Fatalf("request again: %d %v", res.Status, res.Body)
	}
	deletionID = uint(data(res)["id"].(float64))
	config.DB.Exec(`UPDATE business_deletions SET requested_at = requested_at - INTERVAL '31 days', purge_after = purge_after - INTERVAL '31 days' WHERE id = ?`, deletionID)
	if res := confirm(platformPassword); res.Status != 409 || !strings.Contains(fmt.Sprint(res.Body["error"]), "download") {
		t.Fatalf("confirm without a downloaded export: %d %v", res.Status, res.Body)
	}
	if rec := fetch(t, "GET", downloadPath(export.ID), token); rec.Code != 200 {
		t.Fatalf("download: %d", rec.Code)
	}
	if res := confirm("not-my-password"); res.Status != 403 {
		t.Fatalf("confirm with a wrong password: %d", res.Status)
	}
	if res := confirm(platformPassword); res.Status != 202 {
		t.Fatalf("confirm: %d %v", res.Status, res.Body)
	}
	if res := confirm(platformPassword); res.Status != 409 {
		t.Fatalf("confirm twice: %d", res.Status)
	}
	// the request itself deleted nothing
	if countRows(t, "customers", a.ID) == 0 || countRows(t, "invoices", a.ID) == 0 {
		t.Fatal("data was deleted before the worker ran")
	}

	// the worker deletes the business, and only that business
	if failures := controllers.RunMaintenance(time.Now().UTC()); len(failures) > 0 {
		t.Fatalf("maintenance: %v", failures)
	}
	var deletion models.BusinessDeletion
	config.DB.First(&deletion, deletionID)
	if deletion.Status != models.DeletionCompleted || deletion.CompletedAt == nil || deletion.Counts == nil {
		t.Fatalf("deletion: %+v", deletion)
	}
	var counts map[string]int64
	json.Unmarshal([]byte(*deletion.Counts), &counts)
	for table, least := range map[string]int64{"customers": 1, "vehicles": 1, "invoices": 1, "invoice_items": 1, "payments": 1, "banks": 1,
		"expenses": 1, "expense_attachments": 1, "expense_categories": 1, "settings": 1, "business_memberships": 2, "users": 2, "businesses": 1} {
		if counts[table] < least {
			t.Errorf("deleted %s: %d", table, counts[table])
		}
	}
	var left int64
	config.DB.Raw("SELECT count(*) FROM businesses WHERE id = ?", a.ID).Scan(&left)
	if left != 0 {
		t.Fatal("the business row is still there")
	}
	for _, table := range []string{"customers", "vehicles", "invoices", "payments", "banks", "expense_categories", "expenses",
		"expense_attachments", "settings", "business_modules", "business_memberships"} {
		if n := countRows(t, table, a.ID); n != 0 {
			t.Errorf("%s still has %d rows of the deleted business", table, n)
		}
	}
	config.DB.Raw("SELECT count(*) FROM users WHERE id IN ?", aUsers).Scan(&left)
	if left != 0 {
		t.Errorf("%d users of the deleted business are left", left)
	}
	if _, err := os.Stat(filepath.Join(dir, export.FileName)); !os.IsNotExist(err) {
		t.Error("the export file of the deleted business is still there")
	}
	if rec := fetch(t, "GET", downloadPath(export.ID), token); rec.Code != 410 {
		t.Errorf("download after the deletion: %d", rec.Code)
	}
	// the evidence stays: audit rows (without before/after snapshots or the member a support session acted as), the
	// deletion row, the anonymised support session
	var purgeRows, snapshots int64
	config.DB.Raw("SELECT count(*) FROM platform_audit_log WHERE action = 'business.purge' AND business_name = ? AND business_id IS NULL", aName).Scan(&purgeRows)
	config.DB.Raw("SELECT count(*) FROM platform_audit_log WHERE business_name = ? AND (detail->'before' IS NOT NULL OR detail->'after' IS NOT NULL OR detail->'acting_as' IS NOT NULL)", aName).Scan(&snapshots)
	if purgeRows != 1 || snapshots != 0 {
		t.Errorf("audit after the deletion: purge rows %d, rows with snapshots %d", purgeRows, snapshots)
	}
	var history []string
	config.DB.Raw("SELECT action FROM platform_audit_log WHERE business_name = ? ORDER BY id", aName).Scan(&history)
	for _, want := range []string{"business.archive", "business.deletion_request", "business.deletion_cancel", "business.deletion_confirm", "business.purge"} {
		if !contains(history, want) {
			t.Errorf("audit is missing %s: %v", want, history)
		}
	}
	session := sessionRow(t, sessionID)
	if session.TargetEmail != "" || session.TargetName != "Removed user" || session.BusinessID != nil {
		t.Errorf("support session after the deletion: %+v", session)
	}
	// the other business is untouched and still works
	if after := snapshot(t, b.ID); after != bBefore {
		t.Fatal("the deletion changed another business's data")
	}
	if res := call(t, "GET", b.Base+"/customer", b.Token, nil); res.Status != 200 {
		t.Fatalf("other business after the deletion: %d", res.Status)
	}

	// running again changes nothing; a deletion whose business is already gone is simply completed
	controllers.RunMaintenance(time.Now().UTC())
	config.DB.Raw("SELECT count(*) FROM platform_audit_log WHERE action = 'business.purge' AND business_name = ?", aName).Scan(&purgeRows)
	if purgeRows != 1 {
		t.Fatalf("the purge ran twice: %d", purgeRows)
	}
	var replay models.BusinessDeletion
	now := time.Now().UTC()
	config.DB.Exec(`INSERT INTO business_deletions (deleted_business_id, business_name, business_code, status, reason, requested_by_email,
		requested_at, purge_after, confirmed_at, confirmed_by_email) VALUES (?, ?, ?, 'confirmed', 'Retry after a crash', 'x@test.local', ?, ?, ?, 'x@test.local')`,
		a.ID, aName, aCode, now.Add(-40*24*time.Hour), now.Add(-9*24*time.Hour), now.Add(-time.Hour))
	controllers.RunMaintenance(now)
	config.DB.Where("deleted_business_id = ? AND reason = 'Retry after a crash'", a.ID).First(&replay)
	if replay.Status != models.DeletionCompleted {
		t.Fatalf("a retried deletion of a business already gone: %+v", replay)
	}
}

func TestDeletionRefusedWhenTheBusinessChanged(t *testing.T) {
	useExportDir(t)
	token := platformLogin(t)
	businessID, _, email, password := provision(t, token, nil)
	var code string
	config.DB.Raw("SELECT code FROM businesses WHERE id = ?", businessID).Scan(&code)
	call(t, "POST", businessPath(businessID)+"/archive", token, map[string]string{"reason": "Closing the account"})
	export := exportOf(t, token, businessID)
	res := call(t, "POST", businessPath(businessID)+"/deletion", token, map[string]string{"reason": "Business closed", "password": platformPassword, "confirm_code": code})
	if res.Status != 200 {
		t.Fatalf("request: %d %v", res.Status, res.Body)
	}
	deletionID := uint(data(res)["id"].(float64))
	config.DB.Exec(`UPDATE business_deletions SET requested_at = requested_at - INTERVAL '31 days', purge_after = purge_after - INTERVAL '31 days' WHERE id = ?`, deletionID)
	fetch(t, "GET", downloadPath(export.ID), token)
	if res := call(t, "POST", businessPath(businessID)+"/deletion/confirm", token, map[string]string{"password": platformPassword, "confirm_code": code}); res.Status != 202 {
		t.Fatalf("confirm: %d %v", res.Status, res.Body)
	}
	// someone reactivated the business behind the workflow's back: the worker must refuse, and delete nothing
	config.DB.Exec("UPDATE businesses SET status = 'active' WHERE id = ?", businessID)
	controllers.RunMaintenance(time.Now().UTC())
	var deletion models.BusinessDeletion
	config.DB.First(&deletion, deletionID)
	if deletion.Status != models.DeletionFailed || deletion.LastError == "" {
		t.Fatalf("deletion of a business that is no longer archived: %+v", deletion)
	}
	if countRows(t, "settings", businessID) != 1 || countRows(t, "business_memberships", businessID) != 1 {
		t.Fatal("data was deleted although the deletion was refused")
	}
	if login, _ := appLogin(t, email, password); login.Status != 200 && login.Status != 403 {
		t.Fatalf("login after the refused deletion: %d", login.Status)
	}
	if !contains(auditActions(t, businessID), "business.deletion_failed") {
		t.Error("the failure was not audited")
	}
	// a failed deletion can be cancelled
	config.DB.Exec("UPDATE businesses SET status = 'archived' WHERE id = ?", businessID)
	if res := call(t, "POST", businessPath(businessID)+"/deletion/cancel", token, map[string]string{"reason": "Investigating the failure"}); res.Status != 200 {
		t.Fatalf("cancel a failed deletion: %d %v", res.Status, res.Body)
	}
}
