package auth

import (
	"net/http"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/labstack/echo/v4"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// PlatformAudience marks platform console tokens. Business endpoints refuse any token with an audience, and the
// platform endpoints accept only this one, so a token never works on the other side.
const PlatformAudience = "platform"

const contextPlatformAdminKey = "platform_admin"

// PlatformTokenLifetime is how long a console session lasts.
const PlatformTokenLifetime = 8 * time.Hour

type PlatformClaims struct {
	AdminID         uint  `json:"admin_id"`
	PasswordVersion int64 `json:"pwv"`
	jwt.RegisteredClaims
}

func platformPasswordVersion(admin models.PlatformAdmin) int64 {
	if admin.PasswordChangedAt == nil {
		return 0
	}
	return admin.PasswordChangedAt.UnixMicro()
}

// GeneratePlatformToken issues a console session token for the platform admin.
func GeneratePlatformToken(admin models.PlatformAdmin) (string, error) {
	claims := PlatformClaims{
		AdminID:         admin.ID,
		PasswordVersion: platformPasswordVersion(admin),
		RegisteredClaims: jwt.RegisteredClaims{
			Audience:  jwt.ClaimStrings{PlatformAudience},
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(PlatformTokenLifetime)),
			IssuedAt:  jwt.NewNumericDate(time.Now()),
		},
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(secret)
}

// PlatformAuth lets a request through only with a valid platform token of an active platform admin whose password
// has not changed since the token was issued. The admin is reloaded on every request.
func PlatformAuth(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		header := c.Request().Header.Get("Authorization")
		tokenString := strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
		if tokenString == "" {
			return unauthorized(c)
		}
		claims := &PlatformClaims{}
		_, err := jwt.ParseWithClaims(tokenString, claims, func(t *jwt.Token) (interface{}, error) {
			return secret, nil
		}, jwt.WithValidMethods([]string{"HS256"}), jwt.WithAudience(PlatformAudience), jwt.WithExpirationRequired())
		if err != nil || claims.AdminID == 0 {
			return unauthorized(c)
		}
		var admin models.PlatformAdmin
		if err := config.DB.Where("id = ? AND is_active = true", claims.AdminID).First(&admin).Error; err != nil {
			return unauthorized(c)
		}
		if platformPasswordVersion(admin) != claims.PasswordVersion {
			return unauthorized(c)
		}
		c.Set(contextPlatformAdminKey, admin)
		c.Response().Header().Set("Cache-Control", "no-store")
		return next(c)
	}
}

// CurrentPlatformAdmin is the signed-in platform admin (set by PlatformAuth).
func CurrentPlatformAdmin(c echo.Context) models.PlatformAdmin {
	admin, _ := c.Get(contextPlatformAdminKey).(models.PlatformAdmin)
	return admin
}

// PlatformLoginRateLimit allows a few console sign-in attempts per address, then one every 10 seconds.
func PlatformLoginRateLimit() echo.MiddlewareFunc {
	return RateLimit(0.1, 5)
}

// PlatformForbidden answers a platform request that may not be done.
func PlatformForbidden(c echo.Context, message string) error {
	return c.JSON(http.StatusForbidden, echo.Map{"success": false, "error": message})
}

// SetPlatformAdmin records the admin who is signing in, so the sign-in itself is audited under their name.
func SetPlatformAdmin(c echo.Context, admin models.PlatformAdmin) {
	c.Set(contextPlatformAdminKey, admin)
}
