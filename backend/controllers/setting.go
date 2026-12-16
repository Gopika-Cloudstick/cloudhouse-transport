package controllers

import (
	"fmt"
	"net/http"
	"regexp"
	"strings"

	"github.com/labstack/echo/v4"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

const maxInvoiceNumber = 999999999

var invoicePrefixPattern = regexp.MustCompile(`^[A-Za-z0-9]{0,10}$`)

type SettingInput struct {
	InvoicePrefix      *string `json:"invoice_prefix"`
	InvoiceIncludeYear *bool   `json:"invoice_include_year"`
	InvoicePadding     *int    `json:"invoice_padding"`
	NextInvoiceNumber  *int64  `json:"next_invoice_number"`
	CompanyName        *string `json:"company_name"`
	CompanyAddress     *string `json:"company_address"`
	CompanyPhone       *string `json:"company_phone"`
	CompanyEmail       *string `json:"company_email"`
	CompanyTRN         *string `json:"company_trn"`
	BankName           *string `json:"bank_name"`
	BankAccountName    *string `json:"bank_account_name"`
	BankAccountNo      *string `json:"bank_account_no"`
	BankIBAN           *string `json:"bank_iban"`
	BankBranch         *string `json:"bank_branch"`
	BankSwift          *string `json:"bank_swift"`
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
		{input.CompanyTRN, "company_trn", "TRN", 30, false},
		{input.BankName, "bank_name", "Bank name", 100, false},
		{input.BankAccountName, "bank_account_name", "Account holder", 120, false},
		{input.BankAccountNo, "bank_account_no", "Account number", 40, false},
		{input.BankIBAN, "bank_iban", "IBAN", 40, false},
		{input.BankBranch, "bank_branch", "Branch", 100, false},
		{input.BankSwift, "bank_swift", "SWIFT code", 20, false},
	}
}

type SettingRow struct {
	models.Setting
	InvoiceNumberPreview string `json:"invoice_number_preview"`
}

func settingRow(setting models.Setting) SettingRow {
	preview := FormatInvoiceNumber(setting.InvoicePrefix, setting.InvoiceIncludeYear, setting.InvoicePadding, setting.NextInvoiceNumber, Today().Year())
	return SettingRow{Setting: setting, InvoiceNumberPreview: preview}
}

func GetSetting(c echo.Context) error {
	userID := c.Param("user_id")
	var setting models.Setting
	if _, err := FindActiveUser(userID); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if err := config.DB.First(&setting, 1).Error; err != nil {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Settings not found"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": settingRow(setting)})
}

func UpdateSetting(c echo.Context) error {
	userID := c.Param("user_id")
	var setting models.Setting
	var input SettingInput
	changes := map[string]interface{}{}
	numbering := false
	if _, err := FindActiveUser(userID); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	if err := config.DB.First(&setting, 1).Error; err != nil {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Settings not found"})
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	if input.InvoicePrefix != nil {
		prefix := strings.ToUpper(strings.TrimSpace(*input.InvoicePrefix))
		if !invoicePrefixPattern.MatchString(prefix) {
			return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Prefix can have letters and numbers only, up to 10 characters"})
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
			return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Number of digits must be between 1 and 10"})
		}
		setting.InvoicePadding = *input.InvoicePadding
		changes["invoice_padding"] = *input.InvoicePadding
		numbering = true
	}
	if input.NextInvoiceNumber != nil {
		if *input.NextInvoiceNumber < 1 || *input.NextInvoiceNumber > maxInvoiceNumber {
			return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Next invoice number must be a whole number from 1 to 999999999"})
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
			return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": text.label + " is mandatory"})
		}
		if len([]rune(value)) > text.max {
			return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": fmt.Sprintf("%s can be up to %d characters", text.label, text.max)})
		}
		changes[text.column] = value
	}
	if len(changes) == 0 {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Nothing to update"})
	}
	if numbering {
		var taken int64
		preview := settingRow(setting).InvoiceNumberPreview
		config.DB.Model(&models.Invoice{}).Where("invoice_number = ?", preview).Count(&taken)
		if taken > 0 {
			return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "Invoice number " + preview + " already exists. Choose a higher next number"})
		}
	}
	if err := config.DB.Model(&models.Setting{}).Where("id = ?", 1).Updates(changes).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to save the settings, please try again"})
	}
	config.DB.First(&setting, 1)
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Settings saved", "data": settingRow(setting)})
}
