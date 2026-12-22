package controllers

import (
	"net/http"
	"time"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// The business side of login-as: exchanging the one-time code in the app, ending the session from the app, and the
// Business Admin's history of support sessions in their business.

// SupportLoginInput carries the one-time code from the console.
type SupportLoginInput struct {
	Code string `json:"code"`
}

// returningAll makes an UPDATE fill the model with the changed row.
var returningAll = clause.Returning{}

var invalidSupportCode = echo.Map{"success": false, "error": "This code is not valid or has expired"}

// SupportLogin exchanges a one-time code for a support token. The code works once, for 2 minutes. The session lasts
// 60 minutes from here and is never renewed. Unknown, used and expired codes get the same answer.
func SupportLogin(c echo.Context) error {
	var input SupportLoginInput
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	code := auth.NormalizeSupportCode(input.Code)
	if len(code) != auth.SupportCodeLength {
		return c.JSON(http.StatusUnauthorized, invalidSupportCode)
	}
	now := time.Now().UTC()
	var session models.ImpersonationSession
	// single use: only one request can move the row from "not used" to "used"
	result := config.DB.Model(&session).Clauses(returningAll).
		Where("code_hash = ? AND code_used_at IS NULL AND ended_at IS NULL AND code_expires_at > ?", auth.HashSupportCode(code), now).
		Updates(map[string]interface{}{"code_used_at": now, "started_at": now, "expires_at": now.Add(auth.SupportSessionLifetime),
			"started_ip": c.RealIP(), "started_user_agent": truncate(c.Request().UserAgent(), 300)}) // scope: platform table, one row by its code
	if result.Error != nil || result.RowsAffected != 1 || session.ID == 0 {
		return c.JSON(http.StatusUnauthorized, invalidSupportCode)
	}
	// the member and the business are checked again now, not only when the code was made
	refuse := func(endedBy string) error {
		_, _ = auth.EndSupportSession(config.DB, session, endedBy, nil)
		return c.JSON(http.StatusForbidden, echo.Map{"success": false, "error": "This support session can no longer start"})
	}
	if session.TargetUserID == nil || session.BusinessID == nil {
		return refuse(auth.EndedByTargetChanged)
	}
	var user models.User
	if err := config.DB.Where("id = ? AND is_active = true", *session.TargetUserID).First(&user).Error; err != nil { // scope: users is the shared sign-in identity
		return refuse(auth.EndedByTargetChanged)
	}
	membership, business, err := auth.LoadMembership(user.ID)
	if err != nil || membership.BusinessID != *session.BusinessID || membership.Role != session.TargetRole {
		return refuse(auth.EndedByTargetChanged)
	}
	if auth.AccessError(business) != "" {
		return refuse(auth.EndedByBusinessBlocked)
	}
	var admin models.PlatformAdmin
	if config.DB.First(&admin, session.AdminID).Error != nil || !admin.IsActive { // scope: platform table
		return refuse(auth.EndedByAdminInactive)
	}
	user.Role = membership.Role
	token, err := auth.GenerateSupportToken(user, membership.Role, session)
	if err != nil {
		return refuse(auth.EndedByPlatform)
	}
	_ = auth.SupportAudit(config.DB, session, auth.AuditSupportStart, "", c.RealIP(), c.Request().UserAgent(), map[string]interface{}{"expires_at": session.ExpiresAt})
	row := sessionUser(user, business, auth.EffectiveModules(business.ID))
	row.Impersonation = sessionSupport(session)
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Support session started", "data": echo.Map{"token": token, "user": row}})
}

// EndOwnSupportSession ends the support session of the request (the "End" button of the app's banner).
func EndOwnSupportSession(c echo.Context) error {
	session, ok := auth.CurrentSupportSession(c)
	if !ok {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "This is not a support session"})
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		_, err := auth.EndSupportSession(tx, session, auth.EndedByBusinessUser, nil)
		return err
	})
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't end the session, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Support session ended"})
}

// BusinessSupportSession is what a Business Admin sees of a support session in their business.
type BusinessSupportSession struct {
	ID          uint       `json:"id"`
	AdminName   string     `json:"admin_name"`
	AdminEmail  string     `json:"admin_email"`
	TargetName  string     `json:"target_name"`
	TargetEmail string     `json:"target_email"`
	Mode        string     `json:"mode"`
	Reason      string     `json:"reason"`
	WriteReason string     `json:"write_reason"`
	StartedAt   *time.Time `json:"started_at"`
	ExpiresAt   *time.Time `json:"expires_at"`
	EndedAt     *time.Time `json:"ended_at"`
	EndedBy     string     `json:"ended_by"`
	State       string     `json:"state"`
}

// ListBusinessSupportSessions is the Business Admin's history of support sessions in their own business (sessions
// that started; unused codes are not shown).
func ListBusinessSupportSessions(c echo.Context) error {
	page, limit := PageParams(c.QueryParam("page"), c.QueryParam("limit"))
	if page < 1 || limit < 1 {
		page, limit = 1, 50
	}
	query := config.DB.Model(&models.ImpersonationSession{}).Scopes(ForBusiness(businessOf(c), "impersonation_sessions")).Where("started_at IS NOT NULL")
	var total int64
	query.Count(&total)
	var sessions []models.ImpersonationSession
	if err := query.Order("id DESC").Offset((page - 1) * limit).Limit(limit).Find(&sessions).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't list the support sessions"})
	}
	now := time.Now().UTC()
	rows := make([]BusinessSupportSession, 0, len(sessions))
	for _, s := range sessions {
		rows = append(rows, BusinessSupportSession{ID: s.ID, AdminName: s.AdminName, AdminEmail: s.AdminEmail, TargetName: s.TargetName, TargetEmail: s.TargetEmail,
			Mode: s.Mode, Reason: s.Reason, WriteReason: s.WriteReason, StartedAt: s.StartedAt, ExpiresAt: s.ExpiresAt, EndedAt: s.EndedAt, EndedBy: s.EndedBy, State: s.State(now)})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": echo.Map{"page": page, "limit": limit, "total": total, "total_pages": TotalPages(total, limit), "data": rows}})
}
