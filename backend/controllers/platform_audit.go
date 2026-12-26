package controllers

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// Audit actions. Every platform change writes one row, in the same transaction as the change.
const (
	AuditPlatformLogin      = "platform.login"
	AuditPlatformPassword   = "platform.password_changed"
	AuditBusinessCreate     = "business.create"
	AuditBusinessUpdate     = "business.update"
	AuditBusinessSuspend    = "business.suspend"
	AuditBusinessReactivate = "business.reactivate"
	AuditBusinessArchive    = "business.archive"
	AuditBusinessRestore    = "business.restore"
	AuditBusinessSettings   = "business.settings"
	AuditBusinessLocale     = "business.locale"
	AuditBusinessLogo       = "business.logo"
	AuditBusinessBrand      = "business.brand"
	AuditBusinessModules    = "business.modules"
	AuditUserCreate         = "user.create"
	AuditUserUpdate         = "user.update"
	AuditUserStatus         = "user.status"
	AuditUserRole           = "user.role"
	AuditUserPasswordReset  = "user.password_reset"
)

// AuditEntry is what a platform action records. Before and After are snapshots of what changed.
type AuditEntry struct {
	Action   string
	Business *models.Business
	Reason   string
	Before   interface{}
	After    interface{}
	Extra    map[string]interface{}
}

// AuditReasonHeader carries an optional reason for a save that makes several changes, such as the business wizard's
// (POS's "Reason (optional)" on its Review step): every audit row of the request records it. Percent-encoded UTF-8, as a
// header cannot carry other text.
const AuditReasonHeader = "X-Audit-Reason"

// headerReason is the request's optional audit reason: spaces tidied, up to 500 characters.
func headerReason(c echo.Context) string {
	raw := c.Request().Header.Get(AuditReasonHeader)
	if raw == "" {
		return ""
	}
	text, err := url.QueryUnescape(raw)
	if err != nil {
		return ""
	}
	reason := []rune(strings.Join(strings.Fields(text), " "))
	if len(reason) > 500 {
		reason = reason[:500]
	}
	return string(reason)
}

// WriteAudit records the signed-in platform admin's action. db is the transaction of the change itself, so the change
// and its audit row are saved together or not at all. An action without its own reason records the request's optional
// one (AuditReasonHeader).
func WriteAudit(db *gorm.DB, c echo.Context, entry AuditEntry) error {
	admin := auth.CurrentPlatformAdmin(c)
	if entry.Reason == "" {
		entry.Reason = headerReason(c)
	}
	detail := map[string]interface{}{}
	if entry.Before != nil {
		detail["before"] = entry.Before
	}
	if entry.After != nil {
		detail["after"] = entry.After
	}
	for key, value := range entry.Extra {
		detail[key] = value
	}
	raw, err := json.Marshal(detail)
	if err != nil {
		return err
	}
	row := models.PlatformAudit{
		AdminEmail: admin.Email, Action: entry.Action, Reason: entry.Reason, Detail: models.RawJSON(raw),
		IP: c.RealIP(), UserAgent: truncate(c.Request().UserAgent(), 300),
	}
	if admin.ID != 0 {
		id := admin.ID
		row.AdminID = &id
	}
	if entry.Business != nil && entry.Business.ID != 0 {
		id := entry.Business.ID
		row.BusinessID, row.BusinessName = &id, entry.Business.Name
	}
	return db.Create(&row).Error // scope: platform table, not business data
}

func truncate(value string, max int) string {
	if len([]rune(value)) <= max {
		return value
	}
	return string([]rune(value)[:max])
}

// ListAuditActions feeds the action filter on the Audit Log page: every action that has been recorded.
func ListAuditActions(c echo.Context) error {
	actions := []string{}
	if err := config.DB.Model(&models.PlatformAudit{}).Distinct("action").Order("action").Pluck("action", &actions).Error; err != nil { // scope: platform table
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't load the activity log"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": actions})
}

// ListAudit lists platform actions, newest first, optionally for one business, one action or one admin.
func ListAudit(c echo.Context) error {
	page, limit := PageParams(c.QueryParam("page"), c.QueryParam("limit"))
	if page < 1 || limit < 1 {
		page, limit = 1, 50
	}
	query := config.DB.Model(&models.PlatformAudit{}) // scope: platform table
	if id, err := strconv.Atoi(c.QueryParam("business_id")); err == nil && id > 0 {
		query = query.Where("business_id = ?", id)
	}
	if action := strings.TrimSpace(c.QueryParam("action")); action != "" {
		query = query.Where("action = ? OR action LIKE ?", action, action+".%")
	}
	if id, err := strconv.Atoi(c.QueryParam("admin_id")); err == nil && id > 0 {
		query = query.Where("admin_id = ?", id)
	}
	if search := strings.TrimSpace(c.QueryParam("search")); search != "" {
		pattern := "%" + search + "%"
		query = query.Where("(business_name ILIKE ? OR admin_email ILIKE ? OR reason ILIKE ?)", pattern, pattern, pattern)
	}
	var total int64
	query.Count(&total)
	rows := []models.PlatformAudit{}
	if err := query.Order("created_at DESC, id DESC").Limit(limit).Offset((page - 1) * limit).Find(&rows).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't load the activity log"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": echo.Map{
		"page": page, "limit": limit, "total": total, "total_pages": TotalPages(total, limit), "rows": rows,
	}})
}
