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
)

var secret []byte

const contextUserKey = "auth_user"

type CustomClaims struct {
	UserID int    `json:"user_id"`
	Role   string `json:"role"`
	// PasswordVersion is users.password_changed_at (unix microseconds, 0 when never changed) at the time the token was
	// issued. Changing or resetting the password changes it, which signs out every older session.
	PasswordVersion int64 `json:"pwv"`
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

// authenticate checks the token, that :user_id is the signed-in user, and that the account is still active and
// has the same role and the same password as when the token was issued. On success the user is
// stored in the request context (see CurrentUser).
func authenticate(c echo.Context) (models.User, error, bool) {
	var user models.User
	claims, err := ExtractClaims(c)
	if err != nil {
		return user, unauthorized(c), false
	}
	if userID := c.Param("user_id"); userID != strconv.Itoa(claims.UserID) {
		return user, forbidden(c, "You do not have access to this account"), false
	}
	if err := config.DB.Where("id = ? AND is_active = true", claims.UserID).First(&user).Error; err != nil {
		return user, unauthorized(c), false
	}
	if user.Role != claims.Role || PasswordVersion(user) != claims.PasswordVersion || !CanSignIn(user.Role) {
		return user, unauthorized(c), false
	}
	c.Set(contextUserKey, user)
	return user, nil, true
}

// UserMiddleware allows any signed-in user (admin or staff).
func UserMiddleware(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		if _, failure, ok := authenticate(c); !ok {
			return failure
		}
		return next(c)
	}
}

// Require allows signed-in users whose role has the permission.
func Require(permission string) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			if _, failure, ok := authenticate(c); !ok {
				return failure
			}
			if !Can(c, permission) {
				return Forbidden(c)
			}
			return next(c)
		}
	}
}

// CurrentUser returns the user loaded by UserMiddleware or Require.
func CurrentUser(c echo.Context) models.User {
	user, _ := c.Get(contextUserKey).(models.User)
	return user
}

// Can reports whether the signed-in user has the permission.
func Can(c echo.Context, permission string) bool {
	return RoleCan(CurrentUser(c).Role, permission)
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
