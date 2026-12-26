package controllers

import (
	"net/http"
	"time"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// "Rebuild", as in the POS console, adapted to Transport: there is no per-business installer to build, so a rebuild
// re-derives what a business keeps stored from its own records: every invoice's paid amount from its payments, and its
// status from the paid amount (cancelled and closed invoices keep their status). It mends invoices whose stored figures
// drifted (an interrupted save, a manual database edit) and changes nothing that is already right.

const AuditBusinessRebuild = "business.rebuild"

// RebuildResult is what one business's rebuild found and mended.
type RebuildResult struct {
	BusinessID uint      `json:"business_id"`
	Invoices   int64     `json:"invoices"`
	Payments   int64     `json:"payments"`
	Fixed      int64     `json:"fixed"`
	FinishedAt time.Time `json:"finished_at"`
}

// RebuildTarget is one business the "Rebuild all" window rebuilds, in every mode and status.
type RebuildTarget struct {
	ID   uint   `json:"id"`
	Name string `json:"name"`
	Code string `json:"code"`
}

// ListRebuildTargets lists every business (production and demo, any status) for "Rebuild all".
func ListRebuildTargets(c echo.Context) error {
	targets := []RebuildTarget{}
	err := config.DB.Model(&models.Business{}).Select("id, name, code").Order("name, id").Scan(&targets).Error // scope: the platform console lists every business
	if err != nil {
		return c.JSON(http.StatusInternalServerError, echo.Map{"success": false, "error": "Unable to load the businesses, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": targets})
}

const rebuildInvoices = `
WITH figures AS (
	SELECT inv.id, COALESCE(SUM(pay.amount), 0) AS paid
	FROM invoices inv
	LEFT JOIN payments pay ON pay.invoice_id = inv.id AND pay.business_id = inv.business_id
	WHERE inv.business_id = @business
	GROUP BY inv.id
), derived AS (
	SELECT f.id, f.paid,
		CASE WHEN i.status IN ('cancelled', 'closed') THEN i.status
			WHEN f.paid >= i.total THEN 'paid'
			WHEN f.paid > 0 THEN 'partial'
			ELSE 'unpaid' END AS status
	FROM figures f JOIN invoices i ON i.id = f.id AND i.business_id = @business
)
UPDATE invoices SET paid_amount = derived.paid, status = derived.status
FROM derived
WHERE invoices.id = derived.id AND invoices.business_id = @business
	AND (invoices.paid_amount <> derived.paid OR invoices.status <> derived.status)`

// RebuildBusiness re-derives one business's invoice figures; the console calls it once per business for "Rebuild all".
func RebuildBusiness(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	var input ReasonInput
	if err := c.Bind(&input); err != nil {
		return badRequest(c, "Invalid input")
	}
	reason, message := optionalReason(input.Reason)
	if message != "" {
		return badRequest(c, message)
	}
	result := RebuildResult{BusinessID: business.ID}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		// the invoices are locked first, so a payment saved meanwhile waits instead of being missed
		if err := tx.Exec("SELECT id FROM invoices WHERE business_id = ? FOR UPDATE", business.ID).Error; err != nil { // scope: filtered on business_id
			return err
		}
		if err := tx.Table("invoices").Where("business_id = ?", business.ID).Count(&result.Invoices).Error; err != nil { // scope: filtered on business_id
			return err
		}
		if err := tx.Table("payments").Where("business_id = ?", business.ID).Count(&result.Payments).Error; err != nil { // scope: filtered on business_id
			return err
		}
		update := tx.Exec(rebuildInvoices, map[string]interface{}{"business": business.ID}) // scope: raw query filters on @business
		if update.Error != nil {
			return update.Error
		}
		result.Fixed = update.RowsAffected
		return WriteAudit(tx, c, AuditEntry{Action: AuditBusinessRebuild, Business: &business, Reason: reason,
			After: echo.Map{"invoices": result.Invoices, "payments": result.Payments, "fixed": result.Fixed}})
	})
	if err != nil {
		return c.JSON(http.StatusInternalServerError, echo.Map{"success": false, "error": "The rebuild did not finish; nothing was changed. Please try again"})
	}
	result.FinishedAt = time.Now().UTC()
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": result})
}
