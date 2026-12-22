package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/labstack/echo/v4"
	"gorm.io/gorm"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// Login-as ("support sessions"). A support token is a business token with its own audience (aud=support) and the
// session id (imp). It is refused by the platform API, a normal business token can never carry imp, and every request
// re-checks the session in the database: not ended, not expired, the admin still active, the business still active
// and the member still the same.

// SupportAudience marks support (login-as) tokens.
const SupportAudience = "support"

const (
	// SupportCodeLifetime is how long the one-time code can be exchanged.
	SupportCodeLifetime = 2 * time.Minute
	// SupportSessionLifetime is the hard limit of a support session. It is never renewed.
	SupportSessionLifetime = 60 * time.Minute
	// SupportCodeLength is the number of characters of the one-time code.
	SupportCodeLength = 8
)

// Ways a support session ends.
const (
	EndedByPlatform        = "platform"
	EndedByBusinessUser    = "business_user"
	EndedByExpired         = "expired"
	EndedByAdminInactive   = "admin_inactive"
	EndedByAdminPassword   = "admin_password_changed"
	EndedByBusinessBlocked = "business_unavailable"
	EndedByTargetChanged   = "member_unavailable"
	EndedByReplaced        = "replaced"
)

// Audit actions of support sessions (see controllers/platform_audit.go for the platform actions).
const (
	AuditSupportRequest = "impersonation.request"
	AuditSupportStart   = "impersonation.start"
	AuditSupportAccess  = "impersonation.access"
	AuditSupportWrite   = "impersonation.write"
	AuditSupportDenied  = "impersonation.denied"
	AuditSupportEnd     = "impersonation.end"
)

const (
	contextSupportKey       = "auth_support_session"
	contextSupportDeniedKey = "auth_support_denied"
)

// supportAlphabet has no 0/O or 1/I: the code is read from a screen and typed on a phone. Exactly 32 characters, so
// every random byte maps to one without bias (256 = 8 x 32). 32^8 is about 10^12 codes.
const supportAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

// NewSupportCode returns a fresh one-time code from crypto/rand.
func NewSupportCode() (string, error) {
	buf := make([]byte, SupportCodeLength)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	out := make([]byte, SupportCodeLength)
	for i, b := range buf {
		out[i] = supportAlphabet[int(b)%len(supportAlphabet)]
	}
	return string(out), nil
}

// NormalizeSupportCode removes spaces and dashes and upper-cases, so "abcd-efgh" works.
func NormalizeSupportCode(code string) string {
	code = strings.ToUpper(code)
	return strings.NewReplacer(" ", "", "-", "", "\t", "").Replace(code)
}

// HashSupportCode is the stored form of a code: HMAC-SHA256 keyed with the server secret, so a copy of the database
// alone does not allow testing guesses offline.
func HashSupportCode(code string) string {
	mac := hmac.New(sha256.New, append([]byte("support-code:"), secret...))
	mac.Write([]byte(NormalizeSupportCode(code)))
	return hex.EncodeToString(mac.Sum(nil))
}

// GenerateSupportToken issues the token of a started support session. It expires with the session.
func GenerateSupportToken(user models.User, role string, session models.ImpersonationSession) (string, error) {
	claims := CustomClaims{
		UserID:          int(user.ID),
		Role:            role,
		PasswordVersion: PasswordVersion(user),
		Impersonation:   session.ID,
		RegisteredClaims: jwt.RegisteredClaims{
			Audience:  jwt.ClaimStrings{SupportAudience},
			ExpiresAt: jwt.NewNumericDate(*session.ExpiresAt),
			IssuedAt:  jwt.NewNumericDate(time.Now()),
		},
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(secret)
}

// CurrentSupportSession is the support session of the request, if it is one.
func CurrentSupportSession(c echo.Context) (models.ImpersonationSession, bool) {
	session, ok := c.Get(contextSupportKey).(models.ImpersonationSession)
	return session, ok
}

// supportBlocked are the routes a support session can never use, even in write mode: the member's own password and
// everything about staff accounts. Anything only the platform can do is on the platform API, which support tokens never
// open.
var supportBlocked = map[string]bool{
	"PATCH /api/v1/users/:user_id/password":                 true,
	"POST /api/v1/users/:user_id/staff":                     true,
	"PATCH /api/v1/users/:user_id/staff/:id/update":         true,
	"PATCH /api/v1/users/:user_id/staff/:id/reset-password": true,
	"DELETE /api/v1/users/:user_id/staff/:id/delete":        true,
}

// supportAlwaysAllowed may be used in read mode although they are not reads.
var supportAlwaysAllowed = map[string]bool{
	"POST /api/v1/users/:user_id/support-session/end": true,
}

func isRead(method string) bool {
	return method == http.MethodGet || method == http.MethodHead || method == http.MethodOptions
}

// checkSupportSession validates the session behind a support token for this request. It returns the session, or a
// reason to end it (and refuse the request).
func checkSupportSession(claims *CustomClaims, user models.User, membership models.BusinessMembership, business models.Business) (models.ImpersonationSession, string) {
	var session models.ImpersonationSession
	if claims.Impersonation == 0 || config.DB.First(&session, claims.Impersonation).Error != nil {
		return session, "missing"
	}
	now := time.Now().UTC()
	switch {
	case session.EndedAt != nil:
		return session, "ended"
	case session.StartedAt == nil || session.ExpiresAt == nil:
		return session, "missing"
	case !now.Before(*session.ExpiresAt):
		return session, EndedByExpired
	case session.TargetUserID == nil || *session.TargetUserID != user.ID || session.TargetRole != membership.Role:
		return session, EndedByTargetChanged
	case session.BusinessID == nil || *session.BusinessID != business.ID || AccessError(business) != "":
		return session, EndedByBusinessBlocked
	}
	var admin models.PlatformAdmin
	if config.DB.First(&admin, session.AdminID).Error != nil || !admin.IsActive {
		return session, EndedByAdminInactive
	}
	return session, ""
}

// EndSupportSession ends an open session (once) and records why. Returns false when it was already ended.
func EndSupportSession(db *gorm.DB, session models.ImpersonationSession, endedBy string, detail map[string]interface{}) (bool, error) {
	now := time.Now().UTC()
	result := db.Model(&models.ImpersonationSession{}).Where("id = ? AND ended_at IS NULL", session.ID).
		Updates(map[string]interface{}{"ended_at": now, "ended_by": endedBy})
	if result.Error != nil || result.RowsAffected == 0 {
		return false, result.Error
	}
	if detail == nil {
		detail = map[string]interface{}{}
	}
	detail["ended_by"] = endedBy
	return true, SupportAudit(db, session, AuditSupportEnd, "", "", "", detail)
}

// SupportAudit writes one audit row for a support session. The row names the real actor (the platform admin) and,
// separately, the member being acted as.
func SupportAudit(db *gorm.DB, session models.ImpersonationSession, action, reason, ip, userAgent string, detail map[string]interface{}) error {
	if detail == nil {
		detail = map[string]interface{}{}
	}
	detail["acting_as"] = map[string]interface{}{"user_id": session.TargetUserID, "email": session.TargetEmail, "role": session.TargetRole}
	detail["mode"] = session.Mode
	raw, err := json.Marshal(detail)
	if err != nil {
		return err
	}
	adminID, sessionID := session.AdminID, session.ID
	if len(userAgent) > 300 {
		userAgent = userAgent[:300]
	}
	row := models.PlatformAudit{AdminID: &adminID, AdminEmail: session.AdminEmail, BusinessID: session.BusinessID, BusinessName: session.BusinessName,
		Action: action, Reason: reason, Detail: models.RawJSON(raw), IP: ip, UserAgent: userAgent, ImpersonationID: &sessionID}
	return db.Create(&row).Error
}

// authenticateSupport is the support-token part of authenticate: the session must be valid, read mode refuses
// changes, and some routes are refused in any mode. ok is false when the request is refused; the response (already
// written) is then in failure. A refusal must never depend on failure being non-nil: writing a response returns nil.
func authenticateSupport(c echo.Context, claims *CustomClaims, user models.User, membership models.BusinessMembership, business models.Business) (failure error, ok bool) {
	session, problem := checkSupportSession(claims, user, membership, business)
	if problem != "" {
		if problem != "missing" && problem != "ended" {
			_, _ = EndSupportSession(config.DB, session, problem, nil)
		}
		return c.JSON(http.StatusUnauthorized, echo.Map{"success": false, "error": "The support session has ended"}), false
	}
	c.Set(contextSupportKey, session)
	route := c.Request().Method + " " + c.Path()
	if supportBlocked[route] {
		c.Set(contextSupportDeniedKey, "blocked")
		return forbidden(c, "This is not available in a support session"), false
	}
	if session.Mode != models.SupportWrite && !isRead(c.Request().Method) && !supportAlwaysAllowed[route] {
		c.Set(contextSupportDeniedKey, "read_only")
		return forbidden(c, "Support session is read-only"), false
	}
	return nil, true
}

// SupportRequestLog records every business API request made with a support token, with its outcome: the route
// pattern, the record id and the status code, never the body. Register it on the whole server.
func SupportRequestLog(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		err := next(c)
		session, ok := CurrentSupportSession(c)
		if !ok {
			return err
		}
		action := AuditSupportAccess
		detail := map[string]interface{}{"method": c.Request().Method, "route": c.Path(), "status": c.Response().Status}
		if id := c.Param("id"); id != "" {
			detail["record_id"] = id
		}
		if denied, _ := c.Get(contextSupportDeniedKey).(string); denied != "" {
			action, detail["denied"] = AuditSupportDenied, denied
		} else if !isRead(c.Request().Method) {
			action = AuditSupportWrite
		}
		_ = SupportAudit(config.DB, session, action, "", c.RealIP(), c.Request().UserAgent(), detail)
		return err
	}
}

// EndSupportSessionsWhere ends every open session matching the condition (for example all sessions of a business that
// was suspended), with an audit row each.
func EndSupportSessionsWhere(db *gorm.DB, endedBy string, query string, args ...interface{}) error {
	var open []models.ImpersonationSession
	if err := db.Where("ended_at IS NULL").Where(query, args...).Find(&open).Error; err != nil {
		return err
	}
	for _, session := range open {
		if _, err := EndSupportSession(db, session, endedBy, nil); err != nil {
			return err
		}
	}
	return nil
}

func endSupportByID(id uint, endedBy string) {
	var session models.ImpersonationSession
	if config.DB.Where("id = ? AND ended_at IS NULL", id).First(&session).Error == nil {
		_, _ = EndSupportSession(config.DB, session, endedBy, nil)
	}
}

// SupportLoginRateLimit limits code exchanges per address: 3 a minute after a burst of 5. With 32^8 possible codes
// valid for 2 minutes, guessing is hopeless even without it.
func SupportLoginRateLimit() echo.MiddlewareFunc {
	return RateLimit(0.05, 5)
}
