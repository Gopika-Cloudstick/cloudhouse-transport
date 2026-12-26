package controllers

import (
	"archive/zip"
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// Business data export. A platform admin asks for one with a reason; the maintenance worker builds a ZIP archive in
// the export directory from one consistent snapshot of the business's rows, records its checksum, and removes it when it
// expires. Archives are downloaded only through the platform API (never served as static files), each download is
// audited, and nothing in them belongs to another business.

const (
	AuditExportRequest  = "business.export_request"
	AuditExportComplete = "business.export_completed"
	AuditExportFailed   = "business.export_failed"
	AuditExportDownload = "business.export_download"
	AuditExportExpired  = "business.export_expired"

	exportLifetime    = 7 * 24 * time.Hour
	exportMaxAttempts = 3
	// work claimed longer ago than this was interrupted (the process stopped); it is handed back to the worker
	staleWork = 30 * time.Minute
	// the format of the archive, so a future reader knows what it is looking at
	exportFormat        = "cloudhouse-transport-business-export"
	exportFormatVersion = 1
)

// ExportDir is where archives are written. Empty means the EXPORT_DIR environment variable, or a private folder in the
// user's cache directory. Tests set it to a temporary folder.
var ExportDir string

var exportFilePattern = regexp.MustCompile(`^export-[0-9]+-[0-9a-f]{32}\.zip$`)

// exportDirectory returns the export folder, created with owner-only permissions.
func exportDirectory() (string, error) {
	dir := ExportDir
	if dir == "" {
		dir = strings.TrimSpace(os.Getenv("EXPORT_DIR"))
	}
	if dir == "" {
		base, err := os.UserCacheDir()
		if err != nil {
			base = os.TempDir()
		}
		dir = filepath.Join(base, "cloudhouse-transport", "exports")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	return dir, nil
}

// writeSystemAudit records an action the background worker carried out on behalf of an admin (no request, no address).
func writeSystemAudit(db *gorm.DB, action string, adminID *uint, adminEmail string, businessID *uint, businessName, reason string, detail map[string]interface{}) error {
	raw, err := json.Marshal(detail)
	if err != nil {
		return err
	}
	row := models.PlatformAudit{AdminID: adminID, AdminEmail: adminEmail, BusinessID: businessID, BusinessName: businessName,
		Action: action, Reason: reason, Detail: models.RawJSON(raw), UserAgent: "maintenance worker"}
	return db.Create(&row).Error // scope: platform table, not business data
}

// ExportInput asks for an export.
type ExportInput struct {
	Reason string `json:"reason"`
}

// RequestExport queues an export of the business's data. 202: the worker builds it shortly.
func RequestExport(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	reason, message := readReason(c)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	admin := auth.CurrentPlatformAdmin(c)
	var export models.BusinessExport
	conflict := ""
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		// one export at a time per business: the row lock makes the check and the insert one step
		if err := tx.Omit("logo").Clauses(clause.Locking{Strength: "UPDATE"}).First(&business, business.ID).Error; err != nil { // scope: the business row itself
			return err
		}
		var open int64
		tx.Model(&models.BusinessExport{}).Where("business_id = ? AND status IN ?", business.ID, []string{models.ExportPending, models.ExportRunning}).Count(&open) // scope: platform table, one business
		if open > 0 {
			conflict = "An export of this business is already being prepared"
			return errLifecycle
		}
		id := business.ID
		adminID := admin.ID
		export = models.BusinessExport{BusinessID: &id, BusinessName: business.Name, BusinessCode: business.Code, Status: models.ExportPending,
			Reason: reason, RequestedBy: &adminID, RequestedByEmail: admin.Email, CreatedAt: time.Now().UTC()}
		if err := tx.Create(&export).Error; err != nil { // scope: platform table, one business
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditExportRequest, Business: &business, Reason: reason, Extra: map[string]interface{}{"export_id": export.ID}})
	})
	if errors.Is(err, errLifecycle) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": conflict})
	}
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't request the export, please try again"})
	}
	KickMaintenance()
	return c.JSON(http.StatusAccepted, echo.Map{"success": true, "message": "The export is being prepared", "data": export})
}

// ListExports lists a business's exports, newest first. File locations are never sent.
func ListExports(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	rows := []models.BusinessExport{}
	if err := config.DB.Where("business_id = ?", business.ID).Order("created_at DESC, id DESC").Limit(50).Find(&rows).Error; err != nil { // scope: platform table, one business
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't list the exports"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": rows})
}

// DownloadExport sends a completed, unexpired archive. Every download is audited.
func DownloadExport(c echo.Context) error {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Export not found"})
	}
	var export models.BusinessExport
	if config.DB.First(&export, id).Error != nil { // scope: platform table, looked up by its own id
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Export not found"})
	}
	now := time.Now().UTC()
	if export.Status != models.ExportCompleted || export.ExpiresAt == nil || !export.ExpiresAt.After(now) || !exportFilePattern.MatchString(export.FileName) {
		return c.JSON(http.StatusGone, echo.Map{"success": false, "error": "This export is not available any more. Request a new one"})
	}
	dir, err := exportDirectory()
	if err != nil {
		return c.JSON(http.StatusInternalServerError, echo.Map{"success": false, "error": "The export could not be read"})
	}
	file, err := os.Open(filepath.Join(dir, export.FileName))
	if err != nil {
		return c.JSON(http.StatusGone, echo.Map{"success": false, "error": "This export is not available any more. Request a new one"})
	}
	defer file.Close()
	if info, statErr := file.Stat(); statErr != nil || info.Size() != export.SizeBytes {
		return c.JSON(http.StatusInternalServerError, echo.Map{"success": false, "error": "The export file is damaged. Request a new one"})
	}
	err = config.DB.Transaction(func(tx *gorm.DB) error {
		updates := map[string]interface{}{"download_count": gorm.Expr("download_count + 1")}
		if export.DownloadedAt == nil {
			updates["downloaded_at"] = now
		}
		if err := tx.Model(&models.BusinessExport{}).Where("id = ?", export.ID).Updates(updates).Error; err != nil { // scope: platform table, one export
			return err
		}
		business := models.Business{Name: export.BusinessName}
		if export.BusinessID != nil {
			business.ID = *export.BusinessID
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditExportDownload, Business: &business,
			Extra: map[string]interface{}{"export_id": export.ID, "sha256": export.SHA256, "size_bytes": export.SizeBytes}})
	})
	if err != nil {
		return c.JSON(http.StatusInternalServerError, echo.Map{"success": false, "error": "Couldn't start the download, please try again"})
	}
	header := c.Response().Header()
	header.Set("Cache-Control", "no-store")
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("Content-Type", "application/zip")
	header.Set("Content-Disposition", fmt.Sprintf(`attachment; filename="cloudhouse-%s-export-%d.zip"`, export.BusinessCode, export.ID))
	header.Set("X-Export-SHA256", export.SHA256)
	header.Set("Access-Control-Expose-Headers", "Content-Disposition, X-Export-SHA256")
	return c.Stream(http.StatusOK, "application/zip", file)
}

// exportTable is one file of the archive: a query returning one JSON object per row, limited to one business.
type exportTable struct {
	name  string
	query string
}

// The tables of an export, in an order that reads naturally. Every query takes the business id once. Binary data
// (the logo, attachment contents) is written as files; password hashes, codes, addresses and agents are left out.
var exportTables = []exportTable{
	{"business", `SELECT to_jsonb(t) - 'logo' FROM businesses t WHERE t.id = ?`},
	{"settings", `SELECT to_jsonb(t) FROM settings t WHERE t.business_id = ?`},
	{"modules", `SELECT to_jsonb(t) FROM business_modules t WHERE t.business_id = ? ORDER BY t.module_key`},
	{"staff", `SELECT jsonb_build_object('user_id', u.id, 'name', u.name, 'email', u.email, 'phone', u.phone, 'role', m.role,
		'is_active', m.is_active, 'joined_at', m.created_at, 'last_login_at', u.last_login_at)
		FROM business_memberships m JOIN users u ON u.id = m.user_id WHERE m.business_id = ? ORDER BY u.id`},
	{"customers", `SELECT to_jsonb(t) FROM customers t WHERE t.business_id = ? ORDER BY t.id`},
	{"vehicles", `SELECT to_jsonb(t) FROM vehicles t WHERE t.business_id = ? ORDER BY t.id`},
	{"banks", `SELECT to_jsonb(t) FROM banks t WHERE t.business_id = ? ORDER BY t.id`},
	{"invoices", `SELECT to_jsonb(t) FROM invoices t WHERE t.business_id = ? ORDER BY t.id`},
	{"invoice_items", `SELECT to_jsonb(t) FROM invoice_items t JOIN invoices i ON i.id = t.invoice_id WHERE i.business_id = ? ORDER BY t.invoice_id, t.id`},
	{"invoice_deductions", `SELECT to_jsonb(t) FROM invoice_deductions t JOIN invoices i ON i.id = t.invoice_id WHERE i.business_id = ? ORDER BY t.invoice_id, t.id`},
	{"payments", `SELECT to_jsonb(t) FROM payments t WHERE t.business_id = ? ORDER BY t.id`},
	{"expense_categories", `SELECT to_jsonb(t) FROM expense_categories t WHERE t.business_id = ? ORDER BY t.id`},
	{"expenses", `SELECT to_jsonb(t) FROM expenses t WHERE t.business_id = ? ORDER BY t.id`},
	{"expense_attachments", `SELECT to_jsonb(t) - 'data' FROM expense_attachments t WHERE t.business_id = ? ORDER BY t.id`},
	{"support_sessions", `SELECT to_jsonb(t) - '{code_hash,ip,user_agent,started_ip,started_user_agent}'::text[]
		FROM impersonation_sessions t WHERE t.business_id = ? AND t.started_at IS NOT NULL ORDER BY t.id`},
	{"audit_log", `SELECT jsonb_build_object('id', a.id, 'action', a.action, 'admin_email', a.admin_email, 'reason', a.reason,
		'detail', a.detail, 'impersonation_id', a.impersonation_id, 'created_at', a.created_at)
		FROM platform_audit_log a WHERE a.business_id = ? ORDER BY a.id`},
}

// archive writes a ZIP and keeps a checksum and size of every entry for the manifest.
type archive struct {
	zip     *zip.Writer
	entries []map[string]interface{}
}

func (a *archive) add(path string, data []byte, extra map[string]interface{}) error {
	header := &zip.FileHeader{Name: path, Method: zip.Deflate}
	header.Modified = time.Now().UTC()
	w, err := a.zip.CreateHeader(header)
	if err != nil {
		return err
	}
	if _, err := w.Write(data); err != nil {
		return err
	}
	sum := sha256.Sum256(data)
	entry := map[string]interface{}{"path": path, "size_bytes": len(data), "sha256": hex.EncodeToString(sum[:])}
	for key, value := range extra {
		entry[key] = value
	}
	a.entries = append(a.entries, entry)
	return nil
}

// csvCell writes a value for a spreadsheet. Text that a spreadsheet would run as a formula gets a leading quote.
func csvCell(value interface{}) string {
	var text string
	switch v := value.(type) {
	case nil:
		return ""
	case string:
		text = v
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64) // a number, never a formula: -150.5 stays a number
	case bool:
		return strconv.FormatBool(v)
	default:
		raw, _ := json.Marshal(v)
		text = string(raw)
	}
	if text != "" && strings.ContainsRune("=+-@\t\r", rune(text[0])) {
		text = "'" + text
	}
	return text
}

// tableCSV turns rows into CSV with one column per field, in a stable order.
func tableCSV(rows []map[string]interface{}) ([]byte, error) {
	seen := map[string]bool{}
	columns := []string{}
	for _, row := range rows {
		for key := range row {
			if !seen[key] {
				seen[key] = true
				columns = append(columns, key)
			}
		}
	}
	sort.Strings(columns)
	var buffer bytes.Buffer
	w := csv.NewWriter(&buffer)
	if err := w.Write(columns); err != nil {
		return nil, err
	}
	for _, row := range rows {
		record := make([]string, len(columns))
		for i, column := range columns {
			record[i] = csvCell(row[column])
		}
		if err := w.Write(record); err != nil {
			return nil, err
		}
	}
	w.Flush()
	return buffer.Bytes(), w.Error()
}

var unsafeFileChars = regexp.MustCompile(`[^A-Za-z0-9._-]+`)

func safeFileName(name string) string {
	name = strings.Trim(unsafeFileChars.ReplaceAllString(filepath.Base(name), "_"), "._")
	if name == "" {
		name = "file"
	}
	if len(name) > 80 {
		name = name[len(name)-80:]
	}
	return name
}

var logoExtensions = map[string]string{"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}

// writeExport writes the archive of one business to w, reading everything in one read-only snapshot, and returns the
// manifest.
func writeExport(export models.BusinessExport, w io.Writer) (map[string]interface{}, error) {
	businessID := *export.BusinessID
	out := &archive{zip: zip.NewWriter(w)}
	tables := []map[string]interface{}{}
	files := []map[string]interface{}{}
	var business models.Business
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&business, businessID).Error; err != nil { // scope: the business row itself
			return err
		}
		for _, table := range exportTables {
			rows := []map[string]interface{}{}
			result, err := tx.Raw(table.query, businessID).Rows() // scope: every export query is limited to the one business
			if err != nil {
				return fmt.Errorf("%s: %w", table.name, err)
			}
			for result.Next() {
				var raw []byte
				if err := result.Scan(&raw); err != nil {
					result.Close()
					return fmt.Errorf("%s: %w", table.name, err)
				}
				row := map[string]interface{}{}
				if err := json.Unmarshal(raw, &row); err != nil {
					result.Close()
					return fmt.Errorf("%s: %w", table.name, err)
				}
				rows = append(rows, row)
			}
			result.Close()
			if err := result.Err(); err != nil {
				return fmt.Errorf("%s: %w", table.name, err)
			}
			data, err := json.MarshalIndent(rows, "", "  ")
			if err != nil {
				return err
			}
			if err := out.add("data/"+table.name+".json", data, map[string]interface{}{"table": table.name, "rows": len(rows)}); err != nil {
				return err
			}
			sheet, err := tableCSV(rows)
			if err != nil {
				return err
			}
			if err := out.add("csv/"+table.name+".csv", sheet, map[string]interface{}{"table": table.name, "rows": len(rows)}); err != nil {
				return err
			}
			tables = append(tables, map[string]interface{}{"name": table.name, "rows": len(rows), "json": "data/" + table.name + ".json", "csv": "csv/" + table.name + ".csv"})
		}
		// attachments one at a time, so a large business does not need all its files in memory at once
		var ids []uint
		if err := tx.Model(&models.ExpenseAttachment{}).Where("business_id = ?", businessID).Order("id").Pluck("id", &ids).Error; err != nil { // scope: one business
			return err
		}
		for _, id := range ids {
			var attachment models.ExpenseAttachment
			if err := tx.Where("business_id = ?", businessID).First(&attachment, id).Error; err != nil { // scope: one business
				return err
			}
			path := fmt.Sprintf("files/attachments/%d-%s", attachment.ID, safeFileName(attachment.FileName))
			if err := out.add(path, attachment.Data, map[string]interface{}{"attachment_id": attachment.ID, "expense_id": attachment.ExpenseID, "content_type": attachment.ContentType}); err != nil {
				return err
			}
			files = append(files, map[string]interface{}{"path": path, "attachment_id": attachment.ID})
		}
		if len(business.Logo) > 0 {
			path := "files/logo." + logoExtensions[business.LogoType]
			if err := out.add(path, business.Logo, map[string]interface{}{"content_type": business.LogoType}); err != nil {
				return err
			}
			files = append(files, map[string]interface{}{"path": path, "logo": true})
		}
		return nil
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return nil, err
	}
	manifest := map[string]interface{}{
		"format":       exportFormat,
		"version":      exportFormatVersion,
		"export_id":    export.ID,
		"generated_at": time.Now().UTC().Format(time.RFC3339),
		"requested_by": export.RequestedByEmail,
		"reason":       export.Reason,
		"business": map[string]interface{}{"id": business.ID, "name": business.Name, "code": business.Code, "status": business.Status,
			"currency": business.Currency, "timezone": business.Timezone},
		"tables":  tables,
		"files":   files,
		"entries": out.entries,
		"notes": []string{
			"Every row keeps its original id; relationships use those ids (for example invoices.customer_id → customers.id).",
			"Amounts are in the business currency. Times are UTC.",
			"Staff passwords, support codes, network addresses and browser details are not included.",
			"CSV cells that a spreadsheet would treat as a formula start with an apostrophe.",
		},
	}
	data, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return nil, err
	}
	if err := out.add("manifest.json", data, nil); err != nil {
		return nil, err
	}
	return manifest, out.zip.Close()
}

// buildExport writes one claimed export to disk: first to a temporary file, then renamed into place.
func buildExport(export models.BusinessExport) (fileName string, size int64, sum string, manifest []byte, err error) {
	if export.BusinessID == nil {
		return "", 0, "", nil, errors.New("the business no longer exists")
	}
	dir, err := exportDirectory()
	if err != nil {
		return "", 0, "", nil, err
	}
	random := make([]byte, 16)
	if _, err := rand.Read(random); err != nil {
		return "", 0, "", nil, err
	}
	fileName = fmt.Sprintf("export-%d-%s.zip", export.ID, hex.EncodeToString(random))
	temp, err := os.OpenFile(filepath.Join(dir, fileName+".part"), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return "", 0, "", nil, err
	}
	defer func() {
		temp.Close()
		os.Remove(temp.Name()) // nothing left behind after a failure; a no-op once renamed
	}()
	hash := sha256.New()
	counter := &countingWriter{}
	details, err := writeExport(export, io.MultiWriter(temp, hash, counter))
	if err != nil {
		return "", 0, "", nil, err
	}
	if err := temp.Sync(); err != nil {
		return "", 0, "", nil, err
	}
	if err := temp.Close(); err != nil {
		return "", 0, "", nil, err
	}
	if err := os.Rename(temp.Name(), filepath.Join(dir, fileName)); err != nil {
		return "", 0, "", nil, err
	}
	summary := map[string]interface{}{"format": details["format"], "version": details["version"], "tables": details["tables"], "files": len(details["files"].([]map[string]interface{}))}
	manifest, _ = json.Marshal(summary)
	return fileName, counter.n, hex.EncodeToString(hash.Sum(nil)), manifest, nil
}

type countingWriter struct{ n int64 }

func (c *countingWriter) Write(p []byte) (int, error) {
	c.n += int64(len(p))
	return len(p), nil
}

// RunExports builds every pending export. Claims are atomic, so two workers never build the same export.
func RunExports(now time.Time) error {
	// an export left "running" by a stopped process goes back to the queue (or fails after too many tries)
	if err := config.DB.Exec(`UPDATE business_exports SET status = CASE WHEN attempts >= ? THEN 'failed' ELSE 'pending' END,
		error = 'Interrupted, will be tried again' WHERE status = 'running' AND started_at < ?`, exportMaxAttempts, now.Add(-staleWork)).Error; err != nil { // scope: platform table
		return err
	}
	for {
		var claimed []models.BusinessExport
		err := config.DB.Raw(`UPDATE business_exports SET status = 'running', started_at = ?, attempts = attempts + 1, error = ''
			WHERE id = (SELECT id FROM business_exports WHERE status = 'pending' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
			RETURNING *`, now).Scan(&claimed).Error // scope: platform table, claims one export
		if err != nil {
			return err
		}
		if len(claimed) == 0 {
			return nil
		}
		finishExport(claimed[0], now)
	}
}

func finishExport(export models.BusinessExport, now time.Time) {
	fileName, size, sum, manifest, buildErr := buildExport(export)
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if buildErr != nil {
			log.Printf("export %d: %v", export.ID, buildErr)
			status := models.ExportPending
			if export.Attempts >= exportMaxAttempts || export.BusinessID == nil {
				status = models.ExportFailed
			}
			if err := tx.Model(&models.BusinessExport{}).Where("id = ? AND status = ?", export.ID, models.ExportRunning).Updates(map[string]interface{}{ // scope: platform table, one export
				"status": status, "error": "The export could not be built",
			}).Error; err != nil {
				return err
			}
			if status != models.ExportFailed {
				return nil
			}
			return writeSystemAudit(tx, AuditExportFailed, export.RequestedBy, export.RequestedByEmail, export.BusinessID, export.BusinessName, export.Reason,
				map[string]interface{}{"export_id": export.ID, "attempts": export.Attempts})
		}
		expires := now.Add(exportLifetime)
		raw := models.RawJSON(manifest)
		result := tx.Model(&models.BusinessExport{}).Where("id = ? AND status = ?", export.ID, models.ExportRunning).Updates(map[string]interface{}{ // scope: platform table, one export
			"status": models.ExportCompleted, "file_name": fileName, "size_bytes": size, "sha256": sum, "manifest": raw,
			"completed_at": now, "expires_at": expires, "error": "",
		})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return errors.New("export is no longer claimed")
		}
		return writeSystemAudit(tx, AuditExportComplete, export.RequestedBy, export.RequestedByEmail, export.BusinessID, export.BusinessName, export.Reason,
			map[string]interface{}{"export_id": export.ID, "size_bytes": size, "sha256": sum, "expires_at": expires})
	})
	if err != nil && buildErr == nil {
		// the row was not updated: the file is not referenced, so the sweep removes it
		log.Printf("export %d: %v", export.ID, err)
	}
}

// ExpireExports removes archives that have expired, and any file in the export folder no current export refers to
// (left over from an interrupted build or a purge).
func ExpireExports(now time.Time) error {
	dir, err := exportDirectory()
	if err != nil {
		return err
	}
	var expired []models.BusinessExport
	if err := config.DB.Where("status = ? AND expires_at <= ?", models.ExportCompleted, now).Find(&expired).Error; err != nil { // scope: platform table
		return err
	}
	for _, export := range expired {
		if exportFilePattern.MatchString(export.FileName) {
			if err := os.Remove(filepath.Join(dir, export.FileName)); err != nil && !os.IsNotExist(err) {
				return err
			}
		}
		err := config.DB.Transaction(func(tx *gorm.DB) error {
			result := tx.Model(&models.BusinessExport{}).Where("id = ? AND status = ?", export.ID, models.ExportCompleted).Update("status", models.ExportExpired) // scope: platform table, one export
			if result.Error != nil || result.RowsAffected == 0 {
				return result.Error
			}
			return writeSystemAudit(tx, AuditExportExpired, nil, "", export.BusinessID, export.BusinessName, "",
				map[string]interface{}{"export_id": export.ID})
		})
		if err != nil {
			return err
		}
	}
	return sweepExportFiles(dir, now)
}

// sweepExportFiles removes export archives that no completed export refers to, and stale partial files.
func sweepExportFiles(dir string, now time.Time) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	var current []string
	if err := config.DB.Model(&models.BusinessExport{}).Where("status = ?", models.ExportCompleted).Pluck("file_name", &current).Error; err != nil { // scope: platform table
		return err
	}
	keep := map[string]bool{}
	for _, name := range current {
		keep[name] = true
	}
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() {
			continue
		}
		// only files old enough that no build can still be finishing them (another instance may be about to record one)
		info, err := entry.Info()
		if err != nil || !info.ModTime().Before(now.Add(-staleWork)) {
			continue
		}
		archive := exportFilePattern.MatchString(name) && !keep[name]
		partial := strings.HasSuffix(name, ".part") && exportFilePattern.MatchString(strings.TrimSuffix(name, ".part"))
		if archive || partial {
			os.Remove(filepath.Join(dir, name))
		}
	}
	return nil
}
