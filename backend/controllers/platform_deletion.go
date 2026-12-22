package controllers

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/common"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// Permanent deletion of a business. Archiving never deletes anything. Deletion is a separate, slow path:
//
//  1. request: the business is archived, a completed export exists, and the admin gives a reason, types the business
//     code and re-enters their password. The deletion is scheduled DeletionWait ahead; the business shows as pending
//     deletion and can still be restored by cancelling.
//  2. confirm: once the waiting period is over, an admin confirms with password and code again, and must have
//     downloaded an export made in the last day, so the data that is about to go has been saved.
//  3. the maintenance worker carries it out in one transaction: all of the business's rows, the users that belonged
//     only to it, and its export files. The audit trail stays, without the before/after snapshots.
//
// No request ever deletes business data itself.

const (
	AuditDeletionRequest   = "business.deletion_request"
	AuditDeletionCancel    = "business.deletion_cancel"
	AuditDeletionConfirm   = "business.deletion_confirm"
	AuditBusinessPurge     = "business.purge"
	AuditDeletionFailed    = "business.deletion_failed"
	DeletionWait           = 30 * 24 * time.Hour
	confirmExportMaxAge    = 24 * time.Hour
	deletionMaxAttempts    = 3
	removedUserPlaceholder = "Removed user"
)

// DeletionInput is the step-up confirmation for requesting or confirming a deletion.
type DeletionInput struct {
	Reason      string `json:"reason"`
	Password    string `json:"password"`
	ConfirmCode string `json:"confirm_code"`
}

// readDeletionInput checks the password and the typed business code. The reason is checked only when needed.
func readDeletionInput(c echo.Context, business models.Business, needReason bool) (DeletionInput, int, string) {
	var input DeletionInput
	if err := c.Bind(&input); err != nil {
		return input, http.StatusBadRequest, "Invalid input"
	}
	input.Reason = strings.Join(strings.Fields(input.Reason), " ")
	if needReason {
		if n := len([]rune(input.Reason)); n < 5 || n > 500 {
			return input, http.StatusBadRequest, "Please give a reason (5 to 500 characters)"
		}
	}
	if !strings.EqualFold(strings.TrimSpace(input.ConfirmCode), business.Code) {
		return input, http.StatusBadRequest, "Type the business code exactly to confirm"
	}
	admin := auth.CurrentPlatformAdmin(c)
	if input.Password == "" || !common.CheckPassword(admin.PasswordHash, input.Password) {
		return input, http.StatusForbidden, "Your password is not correct"
	}
	return input, 0, ""
}

// openDeletion is the business's deletion that is still in progress, if any.
func openDeletion(db *gorm.DB, businessID uint) (models.BusinessDeletion, bool) {
	var deletion models.BusinessDeletion
	err := db.Where("deleted_business_id = ? AND status IN ?", businessID, // scope: platform table, one business
		[]string{models.DeletionScheduled, models.DeletionConfirmed, models.DeletionRunning, models.DeletionFailed}).
		Order("id DESC").First(&deletion).Error
	return deletion, err == nil
}

// RequestDeletion schedules the permanent deletion of an archived business.
func RequestDeletion(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	input, status, message := readDeletionInput(c, business, true)
	if message != "" {
		return c.JSON(status, echo.Map{"success": false, "error": message})
	}
	admin := auth.CurrentPlatformAdmin(c)
	var deletion models.BusinessDeletion
	conflict := ""
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Omit("logo").Clauses(clause.Locking{Strength: "UPDATE"}).First(&business, business.ID).Error; err != nil { // scope: the business row itself
			return err
		}
		if business.Status != models.BusinessArchived {
			conflict = "Archive the business before asking to delete it"
			return errLifecycle
		}
		if _, open := openDeletion(tx, business.ID); open || business.DeletionRequestedAt != nil {
			conflict = "This business is already scheduled for deletion"
			return errLifecycle
		}
		now := time.Now().UTC()
		var export models.BusinessExport
		if tx.Where("business_id = ? AND status = ? AND expires_at > ?", business.ID, models.ExportCompleted, now). // scope: platform table, one business
																Order("completed_at DESC").First(&export).Error != nil {
			conflict = "Export the business's data first. A completed export is needed before it can be deleted"
			return errLifecycle
		}
		id, adminID, exportID := business.ID, admin.ID, export.ID
		deletion = models.BusinessDeletion{BusinessID: &id, DeletedBusinessID: id, BusinessName: business.Name, BusinessCode: business.Code,
			Status: models.DeletionScheduled, Reason: input.Reason, ExportID: &exportID, RequestedBy: &adminID, RequestedByEmail: admin.Email,
			RequestedAt: now, PurgeAfter: now.Add(DeletionWait)}
		if err := tx.Omit("Counts").Create(&deletion).Error; err != nil { // scope: platform table, one business
			return err
		}
		if err := tx.Model(&models.Business{}).Where("id = ?", business.ID).Updates(map[string]interface{}{ // scope: the business row itself
			"deletion_requested_at": now, "purge_after": deletion.PurgeAfter, "updated_at": now,
		}).Error; err != nil {
			return err
		}
		business.DeletionRequestedAt, business.PurgeAfter = &now, &deletion.PurgeAfter
		return WriteAudit(tx, c, AuditEntry{Action: AuditDeletionRequest, Business: &business, Reason: input.Reason,
			Extra: map[string]interface{}{"deletion_id": deletion.ID, "export_id": export.ID, "purge_after": deletion.PurgeAfter}})
	})
	if errors.Is(err, errLifecycle) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": conflict})
	}
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't schedule the deletion, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Deletion scheduled", "data": deletion})
}

// CancelDeletion stops a scheduled (or failed, or not yet started) deletion. The business stays archived.
func CancelDeletion(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	reason, message := readReason(c)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	admin := auth.CurrentPlatformAdmin(c)
	var deletion models.BusinessDeletion
	conflict := ""
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Omit("logo").Clauses(clause.Locking{Strength: "UPDATE"}).First(&business, business.ID).Error; err != nil { // scope: the business row itself
			return err
		}
		var open bool
		if deletion, open = openDeletion(tx, business.ID); !open {
			conflict = "This business is not scheduled for deletion"
			return errLifecycle
		}
		now := time.Now().UTC()
		adminID := admin.ID
		// the worker claims only "confirmed" rows, atomically: a deletion that has started can no longer be cancelled
		result := tx.Model(&models.BusinessDeletion{}).Where("id = ? AND status IN ?", deletion.ID, // scope: platform table, one deletion
			[]string{models.DeletionScheduled, models.DeletionConfirmed, models.DeletionFailed}).Updates(map[string]interface{}{
			"status": models.DeletionCancelled, "cancelled_by": adminID, "cancelled_by_email": admin.Email, "cancelled_at": now, "cancel_reason": reason,
		})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			conflict = "The deletion is already being carried out and can no longer be cancelled"
			return errLifecycle
		}
		if err := tx.Model(&models.Business{}).Where("id = ?", business.ID).Updates(map[string]interface{}{ // scope: the business row itself
			"deletion_requested_at": nil, "purge_after": nil, "updated_at": now,
		}).Error; err != nil {
			return err
		}
		business.DeletionRequestedAt, business.PurgeAfter = nil, nil
		deletion.Status, deletion.CancelledAt, deletion.CancelReason = models.DeletionCancelled, &now, reason
		return WriteAudit(tx, c, AuditEntry{Action: AuditDeletionCancel, Business: &business, Reason: reason,
			Extra: map[string]interface{}{"deletion_id": deletion.ID}})
	})
	if errors.Is(err, errLifecycle) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": conflict})
	}
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't cancel the deletion, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Deletion cancelled", "data": deletion})
}

// ConfirmDeletion gives the final go-ahead once the waiting period is over. The worker then deletes the business.
func ConfirmDeletion(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	_, status, message := readDeletionInput(c, business, false)
	if message != "" {
		return c.JSON(status, echo.Map{"success": false, "error": message})
	}
	admin := auth.CurrentPlatformAdmin(c)
	var deletion models.BusinessDeletion
	conflict := ""
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Omit("logo").Clauses(clause.Locking{Strength: "UPDATE"}).First(&business, business.ID).Error; err != nil { // scope: the business row itself
			return err
		}
		var open bool
		deletion, open = openDeletion(tx, business.ID)
		switch {
		case !open:
			conflict = "This business is not scheduled for deletion"
		case deletion.Status != models.DeletionScheduled && deletion.Status != models.DeletionFailed:
			conflict = "The deletion has already been confirmed"
		case business.Status != models.BusinessArchived:
			conflict = "Only an archived business can be deleted"
		}
		if conflict != "" {
			return errLifecycle
		}
		now := time.Now().UTC()
		if now.Before(deletion.PurgeAfter) {
			conflict = "The waiting period is not over. The deletion can be confirmed from " + deletion.PurgeAfter.Format("2 Jan 2006 15:04") + " UTC"
			return errLifecycle
		}
		// the data about to go must have been saved recently: a fresh export that someone downloaded
		var export models.BusinessExport
		if tx.Where("business_id = ? AND status = ? AND completed_at >= ? AND expires_at > ? AND downloaded_at IS NOT NULL", // scope: platform table, one business
			business.ID, models.ExportCompleted, now.Add(-confirmExportMaxAge), now).Order("completed_at DESC").First(&export).Error != nil {
			conflict = "Make a new export and download it first. The deletion needs an export from the last 24 hours that has been downloaded"
			return errLifecycle
		}
		adminID, exportID := admin.ID, export.ID
		if err := tx.Model(&models.BusinessDeletion{}).Where("id = ? AND status = ?", deletion.ID, deletion.Status).Updates(map[string]interface{}{ // scope: platform table, one deletion
			"status": models.DeletionConfirmed, "confirmed_by": adminID, "confirmed_by_email": admin.Email, "confirmed_at": now,
			"confirm_export_id": exportID, "attempts": 0, "last_error": "",
		}).Error; err != nil {
			return err
		}
		deletion.Status, deletion.ConfirmedAt, deletion.ConfirmedByEmail, deletion.ConfirmExportID = models.DeletionConfirmed, &now, admin.Email, &exportID
		return WriteAudit(tx, c, AuditEntry{Action: AuditDeletionConfirm, Business: &business, Reason: deletion.Reason,
			Extra: map[string]interface{}{"deletion_id": deletion.ID, "export_id": export.ID}})
	})
	if errors.Is(err, errLifecycle) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": conflict})
	}
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't confirm the deletion, please try again"})
	}
	KickMaintenance()
	return c.JSON(http.StatusAccepted, echo.Map{"success": true, "message": "Confirmed. The business will be deleted in the next few minutes", "data": deletion})
}

// ListBusinessDeletions lists the deletion requests of one business, newest first.
func ListBusinessDeletions(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	rows := []models.BusinessDeletion{}
	if err := config.DB.Where("deleted_business_id = ?", business.ID).Order("id DESC").Find(&rows).Error; err != nil { // scope: platform table, one business
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't list the deletions"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": rows})
}

// ListDeletions lists every deletion, including those of businesses that no longer exist.
func ListDeletions(c echo.Context) error {
	page, limit := PageParams(c.QueryParam("page"), c.QueryParam("limit"))
	if page < 1 || limit < 1 {
		page, limit = 1, 50
	}
	query := config.DB.Model(&models.BusinessDeletion{}) // scope: the platform sees every deletion
	if status := c.QueryParam("status"); status != "" {
		query = query.Where("status = ?", status)
	}
	var total int64
	query.Count(&total)
	rows := []models.BusinessDeletion{}
	if err := query.Order("id DESC").Limit(limit).Offset((page - 1) * limit).Find(&rows).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't list the deletions"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": echo.Map{
		"page": page, "limit": limit, "total": total, "total_pages": TotalPages(total, limit), "rows": rows,
	}})
}

// RunDeletions carries out confirmed deletions, one at a time.
func RunDeletions(now time.Time) error {
	// a deletion left "running" by a stopped process rolled back with it; it goes back to the queue
	if err := config.DB.Exec(`UPDATE business_deletions SET status = 'confirmed', last_error = 'Interrupted, will be tried again'
		WHERE status = 'running' AND started_at < ?`, now.Add(-staleWork)).Error; err != nil { // scope: platform table
		return err
	}
	for {
		var claimed []models.BusinessDeletion
		err := config.DB.Raw(`UPDATE business_deletions SET status = 'running', started_at = ?, attempts = attempts + 1
			WHERE id = (SELECT id FROM business_deletions WHERE status = 'confirmed' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
			RETURNING *`, now).Scan(&claimed).Error // scope: platform table, claims one deletion
		if err != nil {
			return err
		}
		if len(claimed) == 0 {
			return nil
		}
		deletion := claimed[0]
		files, purgeErr := purgeBusiness(deletion, now)
		if purgeErr != nil {
			recordDeletionFailure(deletion, purgeErr)
			continue
		}
		removeExportFiles(files)
	}
}

// errDeletionRefused is a reason not to delete that trying again will not fix.
type errDeletionRefused struct{ message string }

func (e errDeletionRefused) Error() string { return e.message }

func recordDeletionFailure(deletion models.BusinessDeletion, cause error) {
	log.Printf("deletion %d of business %d: %v", deletion.ID, deletion.DeletedBusinessID, cause)
	var refused errDeletionRefused
	final := errors.As(cause, &refused) || deletion.Attempts >= deletionMaxAttempts
	status, message := models.DeletionConfirmed, "Failed, will be tried again"
	if final {
		status, message = models.DeletionFailed, "The deletion failed"
		if refused.message != "" {
			message = refused.message
		}
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&models.BusinessDeletion{}).Where("id = ? AND status = ?", deletion.ID, models.DeletionRunning). // scope: platform table, one deletion
																	Updates(map[string]interface{}{"status": status, "last_error": message}).Error; err != nil {
			return err
		}
		if !final {
			return nil
		}
		return writeSystemAudit(tx, AuditDeletionFailed, deletion.ConfirmedBy, deletion.ConfirmedByEmail, deletion.BusinessID, deletion.BusinessName,
			deletion.Reason, map[string]interface{}{"deletion_id": deletion.ID, "attempts": deletion.Attempts, "error": message})
	})
	if err != nil {
		log.Printf("deletion %d: recording the failure: %v", deletion.ID, err)
	}
}

// purgeSteps delete one business's rows, children before parents. Each takes the business id.
var purgeSteps = []struct{ table, query string }{
	{"expense_attachments", `DELETE FROM expense_attachments WHERE business_id = ?`},
	{"expenses", `DELETE FROM expenses WHERE business_id = ?`},
	{"expense_categories", `DELETE FROM expense_categories WHERE business_id = ?`},
	{"payments", `DELETE FROM payments WHERE business_id = ?`},
	{"invoice_deductions", `DELETE FROM invoice_deductions WHERE invoice_id IN (SELECT id FROM invoices WHERE business_id = ?)`},
	{"invoice_items", `DELETE FROM invoice_items WHERE invoice_id IN (SELECT id FROM invoices WHERE business_id = ?)`},
	{"invoices", `DELETE FROM invoices WHERE business_id = ?`},
	{"vehicles", `DELETE FROM vehicles WHERE business_id = ?`},
	{"customers", `DELETE FROM customers WHERE business_id = ?`},
	{"banks", `DELETE FROM banks WHERE business_id = ?`},
	{"settings", `DELETE FROM settings WHERE business_id = ?`},
	{"business_modules", `DELETE FROM business_modules WHERE business_id = ?`},
}

// purgeBusiness deletes everything of one business in one transaction and returns the export files to remove after
// it commits. If anything fails nothing is deleted. A business that is already gone is a completed deletion.
func purgeBusiness(deletion models.BusinessDeletion, now time.Time) ([]string, error) {
	var files []string
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		businessID := deletion.DeletedBusinessID
		counts := map[string]int64{}
		var business models.Business
		err := tx.Omit("logo").Clauses(clause.Locking{Strength: "UPDATE"}).First(&business, businessID).Error // scope: the business row itself
		if errors.Is(err, gorm.ErrRecordNotFound) {
			// deleted by an earlier run whose bookkeeping did not finish: nothing left to do
			return finishDeletion(tx, deletion, counts, now)
		}
		if err != nil {
			return err
		}
		if business.Status != models.BusinessArchived || business.DeletionRequestedAt == nil {
			return errDeletionRefused{"The business is no longer archived and scheduled for deletion"}
		}
		if err := tx.Model(&models.BusinessExport{}).Where("business_id = ? AND file_name <> ''", businessID).Pluck("file_name", &files).Error; err != nil { // scope: one business
			return err
		}
		// the people who worked only here; a person with another business keeps their login
		var userIDs []uint
		if err := tx.Raw(`SELECT m.user_id FROM business_memberships m WHERE m.business_id = ? AND NOT EXISTS
			(SELECT 1 FROM business_memberships o WHERE o.user_id = m.user_id AND o.business_id <> m.business_id)`, businessID).Scan(&userIDs).Error; err != nil { // scope: one business
			return err
		}
		for _, step := range purgeSteps {
			result := tx.Exec(step.query, businessID) // scope: every purge step is limited to the one business
			if result.Error != nil {
				return fmt.Errorf("%s: %w", step.table, result.Error)
			}
			counts[step.table] = result.RowsAffected
		}
		for _, step := range purgeExtraSteps {
			n, err := step.run(tx, businessID)
			if err != nil {
				return fmt.Errorf("%s: %w", step.table, err)
			}
			counts[step.table] = n
		}
		// support sessions stay as evidence, without the member's details
		result := tx.Exec(`UPDATE impersonation_sessions SET target_name = ?, target_email = '' WHERE business_id = ?`, removedUserPlaceholder, businessID) // scope: one business
		if result.Error != nil {
			return result.Error
		}
		counts["support_sessions_anonymised"] = result.RowsAffected
		result = tx.Exec(`DELETE FROM business_memberships WHERE business_id = ?`, businessID) // scope: one business
		if result.Error != nil {
			return result.Error
		}
		counts["business_memberships"] = result.RowsAffected
		if len(userIDs) > 0 {
			result = tx.Exec(`DELETE FROM users WHERE id IN ? AND NOT EXISTS (SELECT 1 FROM business_memberships m WHERE m.user_id = users.id)`, userIDs) // scope: users whose only business this was
			if result.Error != nil {
				return result.Error
			}
			counts["users"] = result.RowsAffected
		}
		// the audit trail stays (it outlives the business), but not the snapshots of the business's details
		result = tx.Exec(`UPDATE platform_audit_log SET detail = ((detail - 'before') - 'after') - 'acting_as' WHERE business_id = ? AND (detail->'before' IS NOT NULL OR detail->'after' IS NOT NULL OR detail->'acting_as' IS NOT NULL)`, businessID) // scope: one business
		if result.Error != nil {
			return result.Error
		}
		counts["audit_rows_redacted"] = result.RowsAffected
		result = tx.Model(&models.BusinessExport{}).Where("business_id = ? AND status IN ?", businessID, // scope: one business
			[]string{models.ExportCompleted, models.ExportPending, models.ExportRunning}).Updates(map[string]interface{}{"status": models.ExportExpired, "error": ""})
		if result.Error != nil {
			return result.Error
		}
		counts["exports_removed"] = int64(len(files))
		result = tx.Exec(`DELETE FROM businesses WHERE id = ?`, businessID) // scope: the business row itself
		if result.Error != nil {
			return result.Error
		}
		counts["businesses"] = result.RowsAffected
		// the business is gone, so its audit row carries the name and the id in the detail
		if err := writeSystemAudit(tx, AuditBusinessPurge, deletion.ConfirmedBy, deletion.ConfirmedByEmail, nil, business.Name, deletion.Reason,
			map[string]interface{}{"deletion_id": deletion.ID, "business_id": businessID, "business_code": business.Code, "counts": counts,
				"requested_by": deletion.RequestedByEmail, "confirmed_by": deletion.ConfirmedByEmail}); err != nil {
			return err
		}
		return finishDeletion(tx, deletion, counts, now)
	})
	return files, err
}

// purgeExtraSteps are deletions added by later parts of the platform (billing), run after the business data.
var purgeExtraSteps []struct {
	table string
	run   func(tx *gorm.DB, businessID uint) (int64, error)
}

func finishDeletion(tx *gorm.DB, deletion models.BusinessDeletion, counts map[string]int64, now time.Time) error {
	raw, err := json.Marshal(counts)
	if err != nil {
		return err
	}
	value := models.RawJSON(raw)
	return tx.Model(&models.BusinessDeletion{}).Where("id = ? AND status = ?", deletion.ID, models.DeletionRunning).Updates(map[string]interface{}{ // scope: platform table, one deletion
		"status": models.DeletionCompleted, "completed_at": now, "counts": value, "last_error": "",
	}).Error
}

// removeExportFiles deletes the archives of a deleted business. A file that cannot be removed now is removed by the
// export sweep later, since no export refers to it any more.
func removeExportFiles(files []string) {
	dir, err := exportDirectory()
	if err != nil {
		return
	}
	for _, name := range files {
		if !exportFilePattern.MatchString(name) {
			continue
		}
		if err := os.Remove(filepath.Join(dir, name)); err != nil && !os.IsNotExist(err) {
			log.Printf("removing export file: %v", err)
		}
	}
}
