package auth

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
	"golang.org/x/time/rate"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
	"cloudhouse-transport/modules"
)

var secret []byte

const contextUserKey = "auth_user"

type CustomClaims struct {
	UserID int    `json:"user_id"`
	Role   string `json:"role"`
	// PasswordVersion is users.password_changed_at (unix microseconds, 0 when never changed) at the time the token was
	// issued. Changing or resetting the password changes it, which signs out every older session.
	PasswordVersion int64 `json:"pwv"`
	// Impersonation is the support session of a login-as token (aud=support); never set on a normal token.
	Impersonation uint `json:"imp,omitempty"`
	jwt.RegisteredClaims
}

func LoadSecret(value string) {
	secret = []byte(value)
}

// PasswordVersion is the value a session token must carry for this user.
func PasswordVersion(user models.User) int64 {
	if user.PasswordChangedAt == nil {
		return 0
	}
	return user.PasswordChangedAt.UnixMicro()
}

// GenerateToken issues a 12 hour session token for the user.
func GenerateToken(user models.User) (string, error) {
	claims := CustomClaims{
		UserID:          int(user.ID),
		Role:            user.Role,
		PasswordVersion: PasswordVersion(user),
		RegisteredClaims: jwt.RegisteredClaims{
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(12 * time.Hour)),
			IssuedAt:  jwt.NewNumericDate(time.Now()),
		},
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(secret)
}

func ExtractClaims(c echo.Context) (*CustomClaims, error) {
	header := c.Request().Header.Get("Authorization")
	tokenString := strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
	claims := &CustomClaims{}
	_, err := jwt.ParseWithClaims(tokenString, claims, func(t *jwt.Token) (interface{}, error) {
		return secret, nil
	}, jwt.WithValidMethods([]string{"HS256"}))
	return claims, err
}

func unauthorized(c echo.Context) error {
	return c.JSON(http.StatusUnauthorized, echo.Map{"success": false, "error": "Session expired, please sign in again"})
}

func forbidden(c echo.Context, message string) error {
	return c.JSON(http.StatusForbidden, echo.Map{"success": false, "error": message})
}

// authenticate checks the token, that :user_id is the signed-in user, that the account and its business membership
// are still active with the same role and the same password as when the token was issued, and that the business may
// be used. On success the user (with the role of their membership), the membership and the business are stored in
// the request context (see CurrentUser, CurrentMembership, CurrentBusiness).
func authenticate(c echo.Context) (models.User, error, bool) {
	var user models.User
	claims, err := ExtractClaims(c)
	// a token for another surface (the platform console) never opens business routes; a support token must say so
	// in its audience, and only a support token may name a support session
	support := len(claims.Audience) == 1 && claims.Audience[0] == SupportAudience
	if err != nil || (len(claims.Audience) > 0 && !support) || (support != (claims.Impersonation != 0)) {
		return user, unauthorized(c), false
	}
	if userID := c.Param("user_id"); userID != strconv.Itoa(claims.UserID) {
		return user, forbidden(c, "You do not have access to this account"), false
	}
	// a support session whose member was deactivated, moved or changed password ends at once
	memberGone := func() error {
		if support {
			endSupportByID(claims.Impersonation, EndedByTargetChanged)
		}
		return unauthorized(c)
	}
	if err := config.DB.Where("id = ? AND is_active = true", claims.UserID).First(&user).Error; err != nil {
		return user, memberGone(), false
	}
	membership, business, err := LoadMembership(user.ID)
	if err != nil {
		return user, memberGone(), false
	}
	if membership.Role != claims.Role || PasswordVersion(user) != claims.PasswordVersion || !CanSignIn(membership.Role) {
		return user, memberGone(), false
	}
	if message := AccessError(business); message != "" {
		if support {
			endSupportByID(claims.Impersonation, EndedByBusinessBlocked)
		}
		return user, c.JSON(http.StatusUnauthorized, echo.Map{"success": false, "error": message}), false
	}
	user.Role = membership.Role
	if support {
		if failure, ok := authenticateSupport(c, claims, user, membership, business); !ok {
			return user, failure, false
		}
	}
	c.Set(contextUserKey, user)
	setBusinessContext(c, membership, business)
	return user, nil, true
}

// UserMiddleware allows any signed-in business user (all of them are Staff).
func UserMiddleware(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		if _, failure, ok := authenticate(c); !ok {
			return failure
		}
		return next(c)
	}
}

// Require allows signed-in users whose role has the permission, in a business that has the permission's module on.
func Require(permission string) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			if _, failure, ok := authenticate(c); !ok {
				return failure
			}
			if key := modules.ForPermission(permission); key != "" && !ModuleOn(c, key) {
				return moduleOff(c, key)
			}
			if !Can(c, permission) {
				return Forbidden(c)
			}
			return next(c)
		}
	}
}

// RequireModule allows signed-in users of a business that has the module on. Use it on routes whose handler checks
// permissions itself (or needs none), so a turned-off module is blocked on the server for every route.
func RequireModule(key string) echo.MiddlewareFunc {
	if _, ok := modules.Get(key); !ok {
		panic("auth.RequireModule: unknown module " + key)
	}
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			if _, failure, ok := authenticate(c); !ok {
				return failure
			}
			if !ModuleOn(c, key) {
				return moduleOff(c, key)
			}
			return next(c)
		}
	}
}

func moduleOff(c echo.Context, key string) error {
	module, _ := modules.Get(key)
	return forbidden(c, module.Name+" is turned off for your business")
}

// CurrentUser returns the user loaded by UserMiddleware or Require.
func CurrentUser(c echo.Context) models.User {
	user, _ := c.Get(contextUserKey).(models.User)
	return user
}

// Can reports whether the signed-in user has the permission: their role allows it and its module is on for their
// business.
func Can(c echo.Context, permission string) bool {
	if key := modules.ForPermission(permission); key != "" && !ModuleOn(c, key) {
		return false
	}
	return RoleCan(CurrentUser(c).Role, permission)
}

// Permissions is what the signed-in user may do: their role's permissions whose module is on.
func Permissions(c echo.Context) []string {
	return modules.Filter(PermissionsFor(CurrentUser(c).Role), EnabledModules(c))
}

// Forbidden is the response for a missing permission.
func Forbidden(c echo.Context) error {
	return forbidden(c, "You do not have permission to do this")
}

// RateLimit limits requests per IP: rate per second with the given burst, remembered for 10 minutes.
func RateLimit(perSecond float64, burst int) echo.MiddlewareFunc {
	return middleware.RateLimiterWithConfig(middleware.RateLimiterConfig{
		Store: middleware.NewRateLimiterMemoryStoreWithConfig(middleware.RateLimiterMemoryStoreConfig{Rate: rate.Limit(perSecond), Burst: burst, ExpiresIn: 10 * time.Minute}),
		IdentifierExtractor: func(c echo.Context) (string, error) {
			return c.RealIP(), nil
		},
		DenyHandler: func(c echo.Context, identifier string, err error) error {
			return c.JSON(http.StatusTooManyRequests, echo.Map{"success": false, "error": "Too many attempts, please wait a minute and try again"})
		},
		ErrorHandler: func(c echo.Context, err error) error {
			return c.JSON(http.StatusForbidden, echo.Map{"success": false, "error": "Request could not be verified"})
		},
	})
}

func LoginRateLimit() echo.MiddlewareFunc {
	return RateLimit(0.2, 5)
}
