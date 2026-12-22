package controllers

import (
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/common"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// PlatformLogin signs a platform admin in to the console. Wrong email and wrong password get the same answer.
func PlatformLogin(c echo.Context) error {
	var input LoginInput
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	email := strings.ToLower(strings.TrimSpace(input.Email))
	if email == "" || input.Password == "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Email and password are required"})
	}
	var admin models.PlatformAdmin
	err := config.DB.Where("email = ? AND is_active = true", email).First(&admin).Error // scope: platform table
	if !common.CheckSignInPassword(err == nil, admin.PasswordHash, input.Password) {
		return c.JSON(http.StatusUnauthorized, echo.Map{"success": false, "error": "Wrong email or password"})
	}
	token, err := auth.GeneratePlatformToken(admin)
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Could not sign you in, please try again"})
	}
	auth.SetPlatformAdmin(c, admin)
	err = config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&models.PlatformAdmin{}).Where("id = ?", admin.ID).Update("last_login_at", gorm.Expr("NOW()")).Error; err != nil { // scope: platform table
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditPlatformLogin})
	})
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Could not sign you in, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": echo.Map{
		"token": token, "admin": admin, "expires_in": int(auth.PlatformTokenLifetime.Seconds()),
	}})
}

// PlatformSession returns the signed-in platform admin.
func PlatformSession(c echo.Context) error {
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": echo.Map{
		"admin": auth.CurrentPlatformAdmin(c), "currencies": common.SupportedCurrencies(),
		// optional parts of the console: billing screens show only when the API has the billing pack on
		"features": echo.Map{"billing": auth.BillingEnabled},
	}})
}

// PlatformChangePassword changes the signed-in platform admin's password. Other console sessions end; this one gets
// a new token.
func PlatformChangePassword(c echo.Context) error {
	var input PasswordInput
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	admin := auth.CurrentPlatformAdmin(c)
	if !common.CheckPassword(admin.PasswordHash, input.CurrentPassword) {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Current password is incorrect"})
	}
	if input.ConfirmPassword != input.NewPassword {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "The two new passwords do not match"})
	}
	if message := common.PlatformPasswordError(input.NewPassword, admin.Email); message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	if input.NewPassword == input.CurrentPassword {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "The new password must be different from the current one"})
	}
	hash, err := common.HashPassword(input.NewPassword)
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Could not update the password, please try again"})
	}
	err = config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&models.PlatformAdmin{}).Where("id = ?", admin.ID). // scope: platform table
											Updates(map[string]interface{}{"password_hash": hash, "password_changed_at": gorm.Expr("NOW()"), "updated_at": gorm.Expr("NOW()")}).Error; err != nil {
			return err
		}
		// support sessions started by this admin end with the old password
		if err := auth.EndSupportSessionsWhere(tx, auth.EndedByAdminPassword, "admin_id = ?", admin.ID); err != nil {
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditPlatformPassword})
	})
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Could not update the password, please try again"})
	}
	var fresh models.PlatformAdmin
	config.DB.First(&fresh, admin.ID) // scope: platform table
	token, err := auth.GeneratePlatformToken(fresh)
	if err != nil {
		return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Password updated. Please sign in again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Password updated", "data": echo.Map{"token": token}})
}
