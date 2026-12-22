package controllers

import (
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

const maxInvoiceNumber = 999999999

var invoicePrefixPattern = regexp.MustCompile(`^[A-Za-z0-9]{0,10}$`)

type SettingInput struct {
	InvoicePrefix       *string `json:"invoice_prefix"`
	InvoiceIncludeYear  *bool   `json:"invoice_include_year"`
	InvoicePadding      *int    `json:"invoice_padding"`
	NextInvoiceNumber   *int64  `json:"next_invoice_number"`
	CompanyName         *string `json:"company_name"`
	CompanyAddress      *string `json:"company_address"`
	CompanyPhone        *string `json:"company_phone"`
	CompanyEmail        *string `json:"company_email"`
	CompanyTRN          *string `json:"company_trn"`
	BankName            *string `json:"bank_name"`
	BankAccountName     *string `json:"bank_account_name"`
	BankAccountNo       *string `json:"bank_account_no"`
	BankIBAN            *string `json:"bank_iban"`
	BankBranch          *string `json:"bank_branch"`
	BankSwift           *string `json:"bank_swift"`
	TaxLabel            *string `json:"tax_label"`
	TaxIDLabel          *string `json:"tax_id_label"`
	InvoiceFooterNote   *string `json:"invoice_footer_note"`
	DefaultPaymentTerms *string `json:"default_payment_terms"`
}

// textSetting describes one free-text setting: the column it is saved in, its label for errors and its limits.
type textSetting struct {
	value    *string
	column   string
	label    string
	max      int
	required bool
}

func textSettings(input *SettingInput) []textSetting {
	return []textSetting{
		{input.CompanyName, "company_name", "Company name", 120, true},
		{input.CompanyAddress, "company_address", "Address", 250, false},
		{input.CompanyPhone, "company_phone", "Phone", 150, false},
		{input.CompanyEmail, "company_email", "Email", 120, false},
		{input.CompanyTRN, "company_trn", "Tax number", 30, false},
		{input.BankName, "bank_name", "Bank name", 100, false},
		{input.BankAccountName, "bank_account_name", "Account holder", 120, false},
		{input.BankAccountNo, "bank_account_no", "Account number", 40, false},
		{input.BankIBAN, "bank_iban", "IBAN", 40, false},
		{input.BankBranch, "bank_branch", "Branch", 100, false},
		{input.BankSwift, "bank_swift", "SWIFT code", 20, false},
		{input.TaxLabel, "tax_label", "Tax name", 20, true},
		{input.TaxIDLabel, "tax_id_label", "Tax number label", 20, true},
		{input.InvoiceFooterNote, "invoice_footer_note", "Invoice footer note", 300, false},
		{input.DefaultPaymentTerms, "default_payment_terms", "Default payment terms", 200, false},
	}
}

type SettingRow struct {
	models.Setting
	InvoiceNumberPreview string `json:"invoice_number_preview"`
}

// settingRow adds the preview of the next invoice number; today is the date in the business's time zone.
func settingRow(setting models.Setting, today time.Time) SettingRow {
	preview := FormatInvoiceNumber(setting.InvoicePrefix, setting.InvoiceIncludeYear, setting.InvoicePadding, setting.NextInvoiceNumber, today.Year())
	return SettingRow{Setting: setting, InvoiceNumberPreview: preview}
}

// loadSetting reads one business's settings.
func loadSetting(businessID uint) (models.Setting, error) {
	return loadSettingFrom(config.DB, businessID)
}

func loadSettingFrom(db *gorm.DB, businessID uint) (models.Setting, error) {
	var setting models.Setting
	err := db.Scopes(ForBusiness(businessID, "settings")).Take(&setting).Error
	return setting, err
}

func GetSetting(c echo.Context) error {
	setting, err := loadSetting(businessOf(c))
	if err != nil {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Settings not found"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": settingRow(setting, todayOf(c))})
}

func UpdateSetting(c echo.Context) error {
	var input SettingInput
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	row, _, status, message := applySettingUpdate(config.DB, businessOf(c), todayOf(c), input)
	if message != "" {
		return c.JSON(status, echo.Map{"success": false, "error": message})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Settings saved", "data": row})
}

// applySettingUpdate validates and saves a partial settings change for one business. It is shared by the app's
// Settings screen and the platform console, so both follow the same rules. It returns the saved settings, the
// settings before the change (for the audit log), and on failure an HTTP status with a message.
func applySettingUpdate(db *gorm.DB, businessID uint, today time.Time, input SettingInput) (SettingRow, models.Setting, int, string) {
	changes := map[string]interface{}{}
	numbering := false
	setting, err := loadSettingFrom(db, businessID)
	if err != nil {
		return SettingRow{}, setting, http.StatusNotFound, "Settings not found"
	}
	before := setting
	if input.InvoicePrefix != nil {
		prefix := strings.ToUpper(strings.TrimSpace(*input.InvoicePrefix))
		if !invoicePrefixPattern.MatchString(prefix) {
			return SettingRow{}, before, http.StatusBadRequest, "Prefix can have letters and numbers only, up to 10 characters"
		}
		setting.InvoicePrefix = prefix
		changes["invoice_prefix"] = prefix
		numbering = true
	}
	if input.InvoiceIncludeYear != nil {
		setting.InvoiceIncludeYear = *input.InvoiceIncludeYear
		changes["invoice_include_year"] = *input.InvoiceIncludeYear
		numbering = true
	}
	if input.InvoicePadding != nil {
		if *input.InvoicePadding < 1 || *input.InvoicePadding > 10 {
			return SettingRow{}, before, http.StatusBadRequest, "Number of digits must be between 1 and 10"
		}
		setting.InvoicePadding = *input.InvoicePadding
		changes["invoice_padding"] = *input.InvoicePadding
		numbering = true
	}
	if input.NextInvoiceNumber != nil {
		if *input.NextInvoiceNumber < 1 || *input.NextInvoiceNumber > maxInvoiceNumber {
			return SettingRow{}, before, http.StatusBadRequest, "Next invoice number must be a whole number from 1 to 999999999"
		}
		setting.NextInvoiceNumber = *input.NextInvoiceNumber
		changes["next_invoice_number"] = *input.NextInvoiceNumber
		numbering = true
	}
	for _, text := range textSettings(&input) {
		if text.value == nil {
			continue
		}
		value := strings.TrimSpace(*text.value)
		if text.required && value == "" {
			return SettingRow{}, before, http.StatusBadRequest, text.label + " is mandatory"
		}
		if len([]rune(value)) > text.max {
			return SettingRow{}, before, http.StatusBadRequest, fmt.Sprintf("%s can be up to %d characters", text.label, text.max)
		}
		changes[text.column] = value
	}
	if len(changes) == 0 {
		return SettingRow{}, before, http.StatusBadRequest, "Nothing to update"
	}
	if numbering {
		var taken int64
		preview := settingRow(setting, today).InvoiceNumberPreview
		db.Scopes(ForBusiness(businessID, "invoices")).Model(&models.Invoice{}).Where("invoice_number = ?", preview).Count(&taken)
		if taken > 0 {
			return SettingRow{}, before, http.StatusConflict, "Invoice number " + preview + " already exists. Choose a higher next number"
		}
	}
	changes["updated_at"] = time.Now().UTC()
	if err := db.Scopes(ForBusiness(businessID, "settings")).Model(&models.Setting{}).Updates(changes).Error; err != nil {
		return SettingRow{}, before, http.StatusBadRequest, "Failed to save the settings, please try again"
	}
	saved, err := loadSettingFrom(db, businessID)
	if err != nil {
		return SettingRow{}, before, http.StatusBadRequest, "Failed to save the settings, please try again"
	}
	return settingRow(saved, today), before, 0, ""
}
