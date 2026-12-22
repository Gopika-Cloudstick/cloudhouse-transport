package controllers

import (
	"bytes"
	"errors"
	"image"
	_ "image/jpeg" // register decoders for DecodeConfig
	_ "image/png"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
	"cloudhouse-transport/modules"
)

// ModuleCatalog lists every module with whether a new business gets it.
func ModuleCatalog(c echo.Context) error {
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": moduleStates(modules.Defaults())})
}

// GetBusinessModules lists the business's modules.
func GetBusinessModules(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": businessModuleStates(business.ID)})
}

// UpdateBusinessModules turns modules on and off for the business. Turning one off hides it in the app and blocks its
// API at once; its data stays.
func UpdateBusinessModules(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	var input struct {
		Enabled []string `json:"enabled"`
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	choice, message := modules.Normalize(input.Enabled)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	before := modules.Keys(auth.LoadModules(business.ID))
	admin := auth.CurrentPlatformAdmin(c)
	adminID := &admin.ID
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := saveModules(tx, business.ID, choice, adminID); err != nil {
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditBusinessModules, Business: &business,
			Before: echo.Map{"modules": before}, After: echo.Map{"modules": modules.Keys(choice)}})
	})
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't save the modules, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Modules saved", "data": businessModuleStates(business.ID)})
}

// GetBusinessSettings returns the business's invoice and company settings.
func GetBusinessSettings(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	setting, err := loadSetting(business.ID)
	if err != nil {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Settings not found"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": settingRow(setting, todayIn(business))})
}

// UpdateBusinessSettings changes the business's settings with the same rules as the app's Settings screen.
func UpdateBusinessSettings(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	var input SettingInput
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	var row SettingRow
	var status int
	var message string
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		var before models.Setting
		row, before, status, message = applySettingUpdate(tx, business.ID, todayIn(business), input)
		if message != "" {
			return errSettingRefused
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditBusinessSettings, Business: &business, Before: before, After: row.Setting})
	})
	if errors.Is(err, errSettingRefused) {
		return c.JSON(status, echo.Map{"success": false, "error": message})
	}
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to save the settings, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Settings saved", "data": row})
}

var errSettingRefused = errors.New("settings refused")

// UpdateBusinessLocale changes the business's currency and time zone. The currency can change only while the business
// has no invoices, payments or expenses, because amounts are never converted.
func UpdateBusinessLocale(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	var input struct {
		Currency string `json:"currency"`
		Timezone string `json:"timezone"`
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	if message := cleanLocale(&input.Currency, &input.Timezone); message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	var conflict string
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Omit("logo").Clauses(clause.Locking{Strength: "UPDATE"}).First(&business, business.ID).Error; err != nil { // scope: the business row itself
			return err
		}
		before := echo.Map{"currency": business.Currency, "timezone": business.Timezone}
		if input.Currency != business.Currency {
			var used int64
			for _, table := range []string{"invoices", "payments", "expenses"} {
				var n int64
				tx.Scopes(ForBusiness(business.ID, table)).Table(table).Count(&n)
				used += n
			}
			if used > 0 {
				conflict = "The currency cannot be changed: this business already has invoices, payments or expenses in " + business.Currency
				return errSettingRefused
			}
			// customers carry the currency they are billed in; with no invoices yet they simply follow the business
			if err := tx.Scopes(ForBusiness(business.ID, "customers")).Model(&models.Customer{}).Where("1 = 1").Update("default_currency", input.Currency).Error; err != nil {
				return err
			}
		}
		now := time.Now().UTC()
		if err := tx.Model(&models.Business{}).Where("id = ?", business.ID).Updates(map[string]interface{}{ // scope: the business row itself
			"currency": input.Currency, "timezone": input.Timezone, "updated_at": now,
		}).Error; err != nil {
			return err
		}
		business.Currency, business.Timezone, business.UpdatedAt = input.Currency, input.Timezone, now
		return WriteAudit(tx, c, AuditEntry{Action: AuditBusinessLocale, Business: &business, Before: before,
			After: echo.Map{"currency": input.Currency, "timezone": input.Timezone}})
	})
	if errors.Is(err, errSettingRefused) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": conflict})
	}
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't save the currency and time zone, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Saved", "data": business})
}

// Logo rules: PNG, JPEG or WEBP, decided from the file's contents (not its name or the browser's claim), up to 1 MB.
// SVG is refused: it can carry scripts.
const maxLogoBytes = 1 << 20

var logoTypes = map[string]bool{"image/png": true, "image/jpeg": true, "image/webp": true}

// readLogo reads and checks the uploaded "logo" file.
func readLogo(c echo.Context) ([]byte, string, string) {
	header, err := c.FormFile("logo")
	if err != nil {
		return nil, "", "Choose a logo file"
	}
	if header.Size > maxLogoBytes {
		return nil, "", "The logo can be up to 1 MB"
	}
	file, err := header.Open()
	if err != nil {
		return nil, "", "Couldn't read the file"
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxLogoBytes+1))
	if err != nil {
		return nil, "", "Couldn't read the file"
	}
	if len(data) > maxLogoBytes {
		return nil, "", "The logo can be up to 1 MB"
	}
	if len(data) == 0 {
		return nil, "", "The file is empty"
	}
	kind := http.DetectContentType(data)
	if !logoTypes[kind] {
		return nil, "", "Use a PNG, JPEG or WEBP image"
	}
	if kind != "image/webp" {
		config, _, err := image.DecodeConfig(bytes.NewReader(data))
		if err != nil || config.Width < 16 || config.Height < 16 || config.Width > 4000 || config.Height > 4000 {
			return nil, "", "The image could not be read, or it is smaller than 16 or larger than 4000 pixels"
		}
	}
	return data, kind, ""
}

// UploadBusinessLogo sets the logo printed on the business's invoices.
func UploadBusinessLogo(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	data, kind, message := readLogo(c)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	return saveLogo(c, business, data, kind)
}

// RemoveBusinessLogo removes the logo.
func RemoveBusinessLogo(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	return saveLogo(c, business, nil, "")
}

func saveLogo(c echo.Context, business models.Business, data []byte, kind string) error {
	now := time.Now().UTC()
	var updatedAt *time.Time
	if data != nil {
		updatedAt = &now
	}
	before := echo.Map{"has_logo": business.LogoUpdatedAt != nil}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&models.Business{}).Where("id = ?", business.ID).Updates(map[string]interface{}{ // scope: the business row itself
			"logo": data, "logo_type": kind, "logo_updated_at": updatedAt, "updated_at": now,
		}).Error; err != nil {
			return err
		}
		business.LogoUpdatedAt = updatedAt
		return WriteAudit(tx, c, AuditEntry{Action: AuditBusinessLogo, Business: &business, Before: before,
			After: echo.Map{"has_logo": data != nil, "type": kind, "bytes": len(data)}})
	})
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't save the logo, please try again"})
	}
	message := "Logo removed"
	if data != nil {
		message = "Logo saved"
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": message, "data": business})
}

// GetPlatformBusinessLogo sends the business's logo to the console.
func GetPlatformBusinessLogo(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	return sendLogo(c, business.ID)
}

// GetBusinessLogo sends the signed-in user's business logo to the app (for printed invoices). The ETag lets the app
// keep its copy until the logo changes.
func GetBusinessLogo(c echo.Context) error {
	return sendLogo(c, businessOf(c))
}

func sendLogo(c echo.Context, businessID uint) error {
	var row struct {
		Logo          []byte
		LogoType      string
		LogoUpdatedAt *time.Time
	}
	config.DB.Table("businesses").Select("logo, logo_type, logo_updated_at").Where("id = ?", businessID).Take(&row) // scope: the business row itself
	if len(row.Logo) == 0 || !logoTypes[row.LogoType] || row.LogoUpdatedAt == nil {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "No logo"})
	}
	etag := `"` + strconv.FormatInt(row.LogoUpdatedAt.UnixMicro(), 36) + `"`
	header := c.Response().Header()
	header.Set("ETag", etag)
	header.Set("Cache-Control", "private, no-cache")
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("Content-Disposition", "inline")
	if c.Request().Header.Get("If-None-Match") == etag {
		return c.NoContent(http.StatusNotModified)
	}
	return c.Blob(http.StatusOK, row.LogoType, row.Logo)
}
