package controllers

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/common"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// Login-as from the console (SUPERADMIN_IMPLEMENTATION_PLAN.md §8.5). The console gets a one-time code; the code is exchanged in the app
// (POST /api/v1/login/support) for a support token. Only a keyed hash of the code is stored.

// LoginAsInput asks for a support session. TargetUserID is optional: the business's first active staff member by default.
// A read-only session needs nothing more: the console's "Login as" is one click per person, as in POS, and every use is
// in the activity log and on the business's Support access list. Write mode needs a reason, its own reason and the
// admin's password again.
type LoginAsInput struct {
	TargetUserID uint   `json:"target_user_id"`
	Mode         string `json:"mode"`
	Reason       string `json:"reason"`
	WriteReason  string `json:"write_reason"`
	Password     string `json:"password"`
}

const minSupportReason = 10

func checkSupportReason(value string, label string) (string, string) {
	value = strings.TrimSpace(value)
	switch {
	case len([]rune(value)) < minSupportReason:
		return value, label + " must be at least 10 characters"
	case len([]rune(value)) > 500:
		return value, label + " can be up to 500 characters"
	}
	return value, ""
}

var errSupportRefused = errors.New("support session refused")

// StartLoginAs creates a support session for one member of an active business and returns its one-time code. The code
// is shown once and never stored.
func StartLoginAs(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	var input LoginAsInput
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	admin := auth.CurrentPlatformAdmin(c)
	if input.Mode == "" {
		input.Mode = models.SupportRead
	}
	if input.Mode != models.SupportRead && input.Mode != models.SupportWrite {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Choose read-only or write access"})
	}
	reason, message := strings.TrimSpace(input.Reason), ""
	if input.Mode == models.SupportWrite || reason != "" {
		reason, message = checkSupportReason(input.Reason, "The reason")
	}
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	writeReason := ""
	if input.Mode == models.SupportWrite {
		if writeReason, message = checkSupportReason(input.WriteReason, "The reason for write access"); message != "" {
			return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
		}
		// step-up: write access needs the admin's password again
		if input.Password == "" || !common.CheckPassword(admin.PasswordHash, input.Password) {
			return c.JSON(http.StatusForbidden, echo.Map{"success": false, "error": "Your password is not correct"})
		}
	}
	code, err := auth.NewSupportCode()
	if err != nil {
		return c.JSON(http.StatusInternalServerError, echo.Map{"success": false, "error": "Couldn't create a code, please try again"})
	}
	var session models.ImpersonationSession
	var refusal string
	err = config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Omit("logo").First(&business, business.ID).Error; err != nil { // scope: the business row itself
			return err
		}
		if problem := auth.AccessError(business); problem != "" {
			refusal = "Login-as is only possible for an active business"
			return errSupportRefused
		}
		var target models.User
		query := businessMembers(tx, business.ID).Where("users.is_active = true AND business_memberships.is_active = true").
			Where("business_memberships.role = ?", auth.RoleStaff)
		if input.TargetUserID != 0 {
			query = query.Where("users.id = ?", input.TargetUserID)
		} else {
			// no one chosen: the business's first active staff member (the account created with the business)
			query = query.Order("users.id ASC")
		}
		if err := query.Take(&target).Error; err != nil {
			refusal = "Choose an active member of this business"
			return errSupportRefused
		}
		// a platform administrator is never a target, even if they also have a business account with the same email
		var platformTwin int64
		tx.Model(&models.PlatformAdmin{}).Where("email = ?", strings.ToLower(target.Email)).Count(&platformTwin) // scope: platform table
		if platformTwin > 0 {
			refusal = "This account belongs to a platform administrator and cannot be used for login-as"
			return errSupportRefused
		}
		// a new code replaces this admin's earlier unused codes for the business
		if err := auth.EndSupportSessionsWhere(tx, auth.EndedByReplaced, "admin_id = ? AND business_id = ? AND started_at IS NULL", admin.ID, business.ID); err != nil {
			return err
		}
		businessID, targetID := business.ID, target.ID
		session = models.ImpersonationSession{
			AdminID: admin.ID, AdminEmail: admin.Email, AdminName: admin.Name, BusinessID: &businessID, BusinessName: business.Name,
			TargetUserID: &targetID, TargetName: target.Name, TargetEmail: target.Email, TargetRole: target.Role,
			Mode: input.Mode, Reason: reason, WriteReason: writeReason, CodeHash: auth.HashSupportCode(code),
			CodeExpiresAt: time.Now().UTC().Add(auth.SupportCodeLifetime), IP: c.RealIP(), UserAgent: truncate(c.Request().UserAgent(), 300),
		}
		if err := tx.Create(&session).Error; err != nil { // scope: platform table, business_id set above
			return err
		}
		return auth.SupportAudit(tx, session, auth.AuditSupportRequest, reason, c.RealIP(), c.Request().UserAgent(),
			map[string]interface{}{"write_reason": writeReason, "code_expires_at": session.CodeExpiresAt})
	})
	if errors.Is(err, errSupportRefused) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": refusal})
	}
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't start the support session, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": echo.Map{"session": session, "code": code, "code_expires_at": session.CodeExpiresAt}})
}

// SupportSessionRow is a session with its state for lists.
type SupportSessionRow struct {
	models.ImpersonationSession
	State string `json:"state"`
}

func supportRows(sessions []models.ImpersonationSession) []SupportSessionRow {
	now := time.Now().UTC()
	rows := make([]SupportSessionRow, 0, len(sessions))
	for _, s := range sessions {
		rows = append(rows, SupportSessionRow{ImpersonationSession: s, State: s.State(now)})
	}
	return rows
}

// ListImpersonations lists support sessions, newest first. Filters: business_id, mine=true (this admin's),
// open=true (pending or active).
func ListImpersonations(c echo.Context) error {
	page, limit := PageParams(c.QueryParam("page"), c.QueryParam("limit"))
	if page < 1 || limit < 1 {
		page, limit = 1, 50
	}
	query := config.DB.Model(&models.ImpersonationSession{}) // scope: platform table, filtered below
	if id, err := strconv.Atoi(c.QueryParam("business_id")); err == nil && id > 0 {
		query = query.Where("business_id = ?", id)
	}
	if c.QueryParam("mine") == "true" {
		query = query.Where("admin_id = ?", auth.CurrentPlatformAdmin(c).ID)
	}
	if c.QueryParam("open") == "true" {
		now := time.Now().UTC()
		query = query.Where("ended_at IS NULL AND ((started_at IS NULL AND code_expires_at > ?) OR (started_at IS NOT NULL AND expires_at > ?))", now, now)
	}
	var total int64
	query.Count(&total)
	var sessions []models.ImpersonationSession
	if err := query.Order("id DESC").Offset((page - 1) * limit).Limit(limit).Find(&sessions).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't list the support sessions"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": echo.Map{"page": page, "limit": limit, "total": total, "total_pages": TotalPages(total, limit), "rows": supportRows(sessions)}})
}

// EndImpersonation ends a support session from the console. Any platform admin may end any session.
func EndImpersonation(c echo.Context) error {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Support session not found"})
	}
	var session models.ImpersonationSession
	if err := config.DB.First(&session, id).Error; err != nil { // scope: platform table
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Support session not found"})
	}
	admin := auth.CurrentPlatformAdmin(c)
	var ended bool
	err = config.DB.Transaction(func(tx *gorm.DB) error {
		ended, err = auth.EndSupportSession(tx, session, auth.EndedByPlatform, map[string]interface{}{"ended_by_admin": admin.Email})
		return err
	})
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't end the session, please try again"})
	}
	if !ended {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "This support session has already ended"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Support session ended"})
}

// ExpireSupportSessions closes sessions whose time is up (codes never used, or sessions past 60 minutes), with an
// audit row each. Run by the maintenance worker; also safe to run any number of times.
func ExpireSupportSessions(now time.Time) error {
	return auth.EndSupportSessionsWhere(config.DB, auth.EndedByExpired,
		"(started_at IS NULL AND code_expires_at <= ?) OR (started_at IS NOT NULL AND expires_at <= ?)", now.UTC(), now.UTC())
}
