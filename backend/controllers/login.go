package controllers

import (
	"net/http"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/common"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
	"cloudhouse-transport/modules"
)

type LoginInput struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type PasswordInput struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
	ConfirmPassword string `json:"confirm_password"`
}

// SessionUser is the signed-in user with what they may do, their business and its modules.
type SessionUser struct {
	models.User
	Permissions []string        `json:"permissions"`
	Business    SessionBusiness `json:"business"`
	Modules     []string        `json:"modules"`
	// Impersonation is set in a support (login-as) session: the app shows a banner that cannot be hidden.
	Impersonation *SessionSupport `json:"impersonation"`
	// Subscription is only sent while the optional billing pack is on (SAAS_BILLING_ENABLED).
	Subscription *auth.SubscriptionInfo `json:"subscription,omitempty"`
}

// SessionSupport tells the app who is acting through a support session, in which mode and until when.
type SessionSupport struct {
	ID         uint      `json:"id"`
	AdminName  string    `json:"admin_name"`
	AdminEmail string    `json:"admin_email"`
	Mode       string    `json:"mode"`
	ExpiresAt  time.Time `json:"expires_at"`
}

func sessionSupport(session models.ImpersonationSession) *SessionSupport {
	if session.ExpiresAt == nil {
		return nil
	}
	return &SessionSupport{ID: session.ID, AdminName: session.AdminName, AdminEmail: session.AdminEmail, Mode: session.Mode, ExpiresAt: *session.ExpiresAt}
}

// SessionBusiness is what the app needs to know about the user's business: its name, locale and invoice wording.
type SessionBusiness struct {
	ID               uint       `json:"id"`
	Name             string     `json:"name"`
	Code             string     `json:"code"`
	Status           string     `json:"status"`
	Currency         string     `json:"currency"`
	CurrencySymbol   string     `json:"currency_symbol"`
	CurrencyName     string     `json:"currency_name"`
	CurrencyMajor    string     `json:"currency_major_name"`
	CurrencyMinor    string     `json:"currency_minor_name"`
	CurrencyDecimals int        `json:"currency_decimals"`
	Timezone         string     `json:"timezone"`
	TaxLabel         string     `json:"tax_label"`
	TaxIDLabel       string     `json:"tax_id_label"`
	LogoUpdatedAt    *time.Time `json:"logo_updated_at"`
	// Brand is the business's look, set by CloudHouse in the console: the app's accent and top bar, and the invoice
	// letterhead. An empty colour means the default CloudHouse Transport look.
	Brand models.Brand `json:"brand"`
}

func sessionUser(user models.User, business models.Business, on map[string]bool) SessionUser {
	info := SessionBusiness{ID: business.ID, Name: business.Name, Code: business.Code, Status: business.Status, Currency: business.Currency,
		Timezone: business.Timezone, LogoUpdatedAt: business.LogoUpdatedAt, Brand: business.Brand, TaxLabel: "VAT", TaxIDLabel: "TRN", CurrencyDecimals: 2}
	if currency, ok := common.LookupCurrency(business.Currency); ok {
		info.CurrencySymbol, info.CurrencyName, info.CurrencyMajor, info.CurrencyMinor, info.CurrencyDecimals =
			currency.Symbol, currency.Name, currency.MajorName, currency.MinorName, currency.Decimals
	}
	if setting, err := loadSetting(business.ID); err == nil {
		info.TaxLabel, info.TaxIDLabel = setting.TaxLabel, setting.TaxIDLabel
	}
	return SessionUser{User: user, Permissions: modules.Filter(auth.PermissionsFor(user.Role), on), Business: info, Modules: modules.Keys(on),
		Subscription: auth.Subscription(business.ID)}
}

// Login signs in an active staff account.
func Login(c echo.Context) error {
	var input LoginInput
	var user models.User
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	email := strings.ToLower(strings.TrimSpace(input.Email))
	if email == "" || input.Password == "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Email and password are required"})
	}
	// scope: users is the shared sign-in identity
	err := config.DB.Where("lower(email) = ? AND is_active = true", email).First(&user).Error
	if !common.CheckSignInPassword(err == nil, user.PasswordHash, input.Password) {
		return c.JSON(http.StatusUnauthorized, echo.Map{"success": false, "error": "Wrong email or password"})
	}
	// Access comes from the membership: the business the user works in and their role there.
	membership, business, err := auth.LoadMembership(user.ID)
	if err != nil || !auth.CanSignIn(membership.Role) {
		return c.JSON(http.StatusForbidden, echo.Map{"success": false, "error": "This account cannot sign in"})
	}
	if message := auth.AccessError(business); message != "" {
		return c.JSON(http.StatusForbidden, echo.Map{"success": false, "error": message})
	}
	user.Role = membership.Role
	// scope: users is the shared sign-in identity
	config.DB.Model(&models.User{}).Where("id = ?", user.ID).Update("last_login_at", gorm.Expr("NOW()"))
	token, err := auth.GenerateToken(user)
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Could not sign you in, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{
		"success": true,
		"message": "Signed in successfully",
		"data":    echo.Map{"token": token, "user": sessionUser(user, business, auth.LoadModules(business.ID))},
	})
}

// GetSession returns the signed-in user with their current permissions, so an open session picks up a change in what
// the role may do without signing in again.
func GetSession(c echo.Context) error {
	row := sessionUser(auth.CurrentUser(c), auth.CurrentBusiness(c), auth.EnabledModules(c))
	if session, ok := auth.CurrentSupportSession(c); ok {
		row.Impersonation = sessionSupport(session)
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": row})
}

// ChangePassword changes the signed-in staff member's own password.
// Other sessions are signed out; this device gets a fresh token in the response so it stays signed in.
func ChangePassword(c echo.Context) error {
	var input PasswordInput
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	user := auth.CurrentUser(c)
	if user.ID == 0 {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if !common.CheckPassword(user.PasswordHash, input.CurrentPassword) {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Current password is incorrect"})
	}
	// confirm_password is optional for older clients; when sent it must match.
	if input.ConfirmPassword != "" && input.ConfirmPassword != input.NewPassword {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "The two new passwords do not match"})
	}
	if message := common.PasswordError(input.NewPassword, user.Email); message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	if input.NewPassword == input.CurrentPassword {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "The new password must be different from the current one"})
	}
	hash, err := common.HashPassword(input.NewPassword)
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Could not update the password, please try again"})
	}
	// scope: the signed-in user's own row
	if err := config.DB.Model(&models.User{}).Where("id = ?", user.ID).Updates(map[string]interface{}{"password_hash": hash, "password_changed_at": gorm.Expr("NOW()")}).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Could not update the password, please try again"})
	}
	var fresh models.User
	// scope: the signed-in user's own row
	if err := config.DB.First(&fresh, user.ID).Error; err != nil {
		return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Password updated. Please sign in again"})
	}
	fresh.Role = user.Role // the membership role, as checked by UserMiddleware
	token, err := auth.GenerateToken(fresh)
	if err != nil {
		return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Password updated. Please sign in again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Password updated successfully", "data": echo.Map{"token": token}})
}
