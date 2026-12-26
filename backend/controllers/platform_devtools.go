package controllers

import (
	"crypto/subtle"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// The platform-wide DevTools PIN, as in the POS console: one six-digit PIN, set in the console, that the Transport app
// asks for before its Developer tools open. The console may read it back (to tell a colleague); the audit log records
// only that it changed, never the PIN.

const (
	devtoolsPinKey      = "devtools_pin"
	AuditDevtoolsPin    = "platform.devtools_pin"
	devtoolsPinRule     = "The PIN must be exactly 6 digits"
	devtoolsPinNotSet   = "No DevTools PIN has been set. Ask your CloudHouse administrator."
	devtoolsPinWrong    = "Incorrect PIN"
	devtoolsPinSaveFail = "Unable to save the PIN, please try again"
)

var devtoolsPinPattern = regexp.MustCompile(`^[0-9]{6}$`)

type devtoolsPinView struct {
	Pin       string     `json:"pin"`
	UpdatedAt *time.Time `json:"updated_at"`
}

func readDevtoolsPin() (models.PlatformSetting, bool) {
	var row models.PlatformSetting
	err := config.DB.Where("key = ?", devtoolsPinKey).First(&row).Error // scope: platform_settings is the platform's own table
	return row, err == nil && row.Value != ""
}

// GetDevtoolsPin returns the current PIN to the console ("" until one is set).
func GetDevtoolsPin(c echo.Context) error {
	view := devtoolsPinView{}
	if row, ok := readDevtoolsPin(); ok {
		view.Pin, view.UpdatedAt = row.Value, &row.UpdatedAt
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": view})
}

// UpdateDevtoolsPin sets the PIN every business's app asks for before its Developer tools open.
func UpdateDevtoolsPin(c echo.Context) error {
	var input struct {
		Pin string `json:"pin"`
	}
	if err := c.Bind(&input); err != nil {
		return badRequest(c, "Invalid input")
	}
	pin := strings.TrimSpace(input.Pin)
	if !devtoolsPinPattern.MatchString(pin) {
		return badRequest(c, devtoolsPinRule)
	}
	admin := auth.CurrentPlatformAdmin(c)
	now := time.Now().UTC()
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		_, wasSet := readDevtoolsPin()
		row := models.PlatformSetting{Key: devtoolsPinKey, Value: pin, UpdatedAt: now}
		if admin.ID != 0 {
			id := admin.ID
			row.UpdatedBy = &id
		}
		if err := tx.Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "key"}},
			DoUpdates: clause.AssignmentColumns([]string{"value", "updated_by", "updated_at"}),
		}).Create(&row).Error; err != nil { // scope: platform_settings is the platform's own table
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditDevtoolsPin, After: echo.Map{"replaced": wasSet}})
	})
	if err != nil {
		return badRequest(c, devtoolsPinSaveFail)
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "DevTools PIN saved", "data": devtoolsPinView{Pin: pin, UpdatedAt: &now}})
}

// VerifyDevtoolsPin is public (the app asks it, signed in or not): it only says whether the PIN is right. Wrong tries
// are limited per address by the route's rate limit.
func VerifyDevtoolsPin(c echo.Context) error {
	var input struct {
		Pin string `json:"pin"`
	}
	if err := c.Bind(&input); err != nil {
		return badRequest(c, "Invalid input")
	}
	row, ok := readDevtoolsPin()
	if !ok {
		return c.JSON(http.StatusForbidden, echo.Map{"success": false, "error": devtoolsPinNotSet})
	}
	if subtle.ConstantTimeCompare([]byte(strings.TrimSpace(input.Pin)), []byte(row.Value)) != 1 {
		return c.JSON(http.StatusForbidden, echo.Map{"success": false, "error": devtoolsPinWrong})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": echo.Map{"valid": true}})
}

// DevtoolsPinRateLimit allows five PIN checks a minute per address, as the POS server does.
func DevtoolsPinRateLimit() echo.MiddlewareFunc {
	return auth.RateLimit(5.0/60.0, 5)
}
