package controllers

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// Production / Demo businesses, the same rules as the other CloudHouse consoles: a demo runs for a number of days
// (1 to 365, the default set in "Demo period"), after which its users are blocked (auth.BusinessAccessError). The
// console can extend it or convert it to production at any time. Nothing is deleted when a demo ends.

const (
	DemoMinDays        = 1
	DemoMaxDays        = 365
	DemoFallbackDays   = 7
	demoDaysSettingKey = "demo_default_days"
)

const (
	AuditDemoExtend   = "business.demo_extend"
	AuditDemoConvert  = "business.demo_convert"
	AuditDemoSettings = "platform.demo_settings"
)

var errNotDemo = errors.New("not a demo")

func validDemoDays(days int) bool { return days >= DemoMinDays && days <= DemoMaxDays }

const demoDaysMessage = "Days must be between 1 and 365"

// demoEnd is the end date of a demo of `days` days from `from`.
func demoEnd(from time.Time, days int) time.Time { return from.UTC().AddDate(0, 0, days) }

// extendDemo adds `days` to a demo, counted from now or from its current end date if that is still ahead.
func extendDemo(now time.Time, current *time.Time, days int) time.Time {
	from := now
	if current != nil && current.After(now) {
		from = *current
	}
	return demoEnd(from, days)
}

// defaultDemoDays is the "Demo period" setting, 7 when it is not set or not valid.
func defaultDemoDays(db *gorm.DB) (int, *time.Time) {
	var row models.PlatformSetting
	if err := db.Where("key = ?", demoDaysSettingKey).First(&row).Error; err != nil { // scope: platform_settings is the platform's own table
		return DemoFallbackDays, nil
	}
	days, err := strconv.Atoi(strings.TrimSpace(row.Value))
	if err != nil || !validDemoDays(days) {
		return DemoFallbackDays, &row.UpdatedAt
	}
	return days, &row.UpdatedAt
}

// GetDemoSettings returns the default demo period.
func GetDemoSettings(c echo.Context) error {
	days, updated := defaultDemoDays(config.DB)
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": echo.Map{"default_days": days, "updated_at": updated}})
}

// UpdateDemoSettings sets the default demo period. Demos already running keep their own end date.
func UpdateDemoSettings(c echo.Context) error {
	var input struct {
		DefaultDays int    `json:"default_days"`
		Reason      string `json:"reason"`
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	if !validDemoDays(input.DefaultDays) {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": demoDaysMessage})
	}
	reason, message := cleanReason(input.Reason)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	admin := auth.CurrentPlatformAdmin(c)
	now := time.Now().UTC()
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		before, _ := defaultDemoDays(tx)
		row := models.PlatformSetting{Key: demoDaysSettingKey, Value: strconv.Itoa(input.DefaultDays), UpdatedAt: now}
		if admin.ID != 0 {
			id := admin.ID
			row.UpdatedBy = &id
		}
		err := tx.Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "key"}},
			DoUpdates: clause.AssignmentColumns([]string{"value", "updated_by", "updated_at"}),
		}).Create(&row).Error // scope: platform_settings is the platform's own table
		if err != nil {
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditDemoSettings, Reason: reason,
			Before: echo.Map{"default_days": before}, After: echo.Map{"default_days": input.DefaultDays}})
	})
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't save the demo period, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Demo period saved", "data": echo.Map{"default_days": input.DefaultDays, "updated_at": now}})
}

// DemoActionInput extends a demo, or converts it to production (optionally with a new name and code).
type DemoActionInput struct {
	Action string `json:"action"`
	Days   int    `json:"days"`
	Name   string `json:"name"`
	Code   string `json:"code"`
	Reason string `json:"reason"`
}

// DemoAction extends a demo business or converts it to production. Each is recorded in the audit log with its reason.
func DemoAction(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	var input DemoActionInput
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	reason, message := cleanReason(input.Reason)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	changes := map[string]interface{}{"updated_at": time.Now().UTC()}
	action := ""
	switch strings.TrimSpace(input.Action) {
	case "extend":
		if !validDemoDays(input.Days) {
			return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": demoDaysMessage})
		}
		action = AuditDemoExtend
	case "convert":
		name := strings.Join(strings.Fields(input.Name), " ")
		code := strings.ToLower(strings.TrimSpace(input.Code))
		if name == "" {
			name = business.Name
		}
		if code == "" {
			code = business.Code
		}
		if len([]rune(name)) > 120 {
			return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Business name can be up to 120 characters"})
		}
		if !businessCodePattern.MatchString(code) {
			return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Code must be 2 to 40 lower-case letters, numbers or dashes, starting with a letter or number"})
		}
		changes["access_mode"] = models.AccessProduction
		changes["demo_expires_at"] = nil
		changes["name"] = name
		changes["code"] = code
		action = AuditDemoConvert
	default:
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Action must be extend or convert"})
	}

	var conflict string
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		// lock the row so two admins cannot change the same demo at once
		if err := tx.Omit("logo").Clauses(clause.Locking{Strength: "UPDATE"}).First(&business, business.ID).Error; err != nil { // scope: the business row itself
			return err
		}
		if business.AccessMode != models.AccessDemo {
			return errNotDemo
		}
		before := business
		if action == AuditDemoExtend {
			changes["demo_expires_at"] = extendDemo(time.Now().UTC(), business.DemoExpiresAt, input.Days)
		}
		if code, ok := changes["code"].(string); ok && code != business.Code {
			var taken int64
			tx.Model(&models.Business{}).Where("code = ? AND id <> ?", code, business.ID).Count(&taken) // scope: businesses is the platform's own table
			if taken > 0 {
				conflict = "A business with the code " + code + " already exists"
				return errCodeTaken
			}
		}
		if err := tx.Model(&models.Business{}).Where("id = ?", business.ID).Updates(changes).Error; err != nil { // scope: the business row itself
			return err
		}
		// a fresh struct: reading into the old one would keep a pointer field (demo_expires_at) the update set to NULL
		business = models.Business{}
		if err := tx.Omit("logo").First(&business, before.ID).Error; err != nil { // scope: the business row itself
			return err
		}
		entry := AuditEntry{Action: action, Business: &business, Reason: reason,
			Before: echo.Map{"access_mode": before.AccessMode, "demo_expires_at": before.DemoExpiresAt, "name": before.Name, "code": before.Code},
			After:  echo.Map{"access_mode": business.AccessMode, "demo_expires_at": business.DemoExpiresAt, "name": business.Name, "code": business.Code}}
		if action == AuditDemoExtend {
			entry.Extra = map[string]interface{}{"days": input.Days}
		}
		return WriteAudit(tx, c, entry)
	})
	switch {
	case errors.Is(err, errNotDemo):
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "This business is not a demo"})
	case errors.Is(err, errCodeTaken):
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": conflict})
	case err != nil:
		if action == AuditDemoConvert && codeTaken(input.Code) {
			return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "That code was just taken, please pick another"})
		}
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't change the demo, please try again"})
	}
	done := "Demo extended"
	if action == AuditDemoConvert {
		done = "Converted to production"
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": done, "data": business})
}

// cleanReason is readReason's rule for a reason given inside a larger body: 5 to 500 characters.
func cleanReason(raw string) (string, string) {
	reason := strings.Join(strings.Fields(raw), " ")
	if len([]rune(reason)) < 5 {
		return "", "Please give a reason (at least 5 characters)"
	}
	if len([]rune(reason)) > 500 {
		return "", "The reason can be up to 500 characters"
	}
	return reason, ""
}
