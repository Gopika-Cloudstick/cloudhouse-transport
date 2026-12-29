package controllers

import (
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/common"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

var (
	businessCodePattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,39}$`)
	countryPattern      = regexp.MustCompile(`^[A-Z]{2}$`)
	slugInvalid         = regexp.MustCompile(`[^a-z0-9]+`)
)

// errEmailTaken and errCodeTaken are provisioning conflicts reported to the console as 409.
var (
	errEmailTaken = errors.New("email taken")
	errCodeTaken  = errors.New("code taken")
)

// BusinessDetailsInput is the editable part of a business (create and update).
type BusinessDetailsInput struct {
	Name         string `json:"name"`
	Code         string `json:"code"`
	ContactName  string `json:"contact_name"`
	ContactEmail string `json:"contact_email"`
	ContactPhone string `json:"contact_phone"`
	Address      string `json:"address"`
	Country      string `json:"country"`
	// AppType: "mobile" or "web" (empty keeps the current one on update, and means mobile on create).
	AppType string `json:"app_type"`
}

// ProvisionInput creates a business with its first staff member.
type ProvisionInput struct {
	BusinessDetailsInput
	Currency      string `json:"currency"`
	Timezone      string `json:"timezone"`
	TaxLabel      string `json:"tax_label"`
	TaxIDLabel    string `json:"tax_id_label"`
	InvoicePrefix string `json:"invoice_prefix"`
	Staff         struct {
		Name  string `json:"name"`
		Email string `json:"email"`
		Phone string `json:"phone"`
	} `json:"staff"`
	Modules []string `json:"modules"`
	// DemoDays makes the new business a demo that runs this many days (1 to 365); nil makes a production business.
	DemoDays *int `json:"demo_days"`
	// Brand is the look set in the wizard's Branding step (optional: the default look without it).
	Brand models.Brand `json:"brand"`
}

// slugify makes a business code from its name: lower-case letters, digits and dashes.
func slugify(name string) string {
	code := strings.Trim(slugInvalid.ReplaceAllString(strings.ToLower(name), "-"), "-")
	if len(code) > 40 {
		code = strings.Trim(code[:40], "-")
	}
	return code
}

// cleanBusinessDetails trims and checks the business details; it returns a message for the console, or "".
func cleanBusinessDetails(input *BusinessDetailsInput, creating bool) string {
	input.Name = strings.Join(strings.Fields(input.Name), " ")
	input.Code = strings.ToLower(strings.TrimSpace(input.Code))
	input.ContactName = strings.TrimSpace(input.ContactName)
	input.ContactEmail = strings.ToLower(strings.TrimSpace(input.ContactEmail))
	input.ContactPhone = strings.TrimSpace(input.ContactPhone)
	input.Address = strings.TrimSpace(input.Address)
	input.Country = strings.ToUpper(strings.TrimSpace(input.Country))
	input.AppType = strings.ToLower(strings.TrimSpace(input.AppType))
	if input.AppType == "" && creating {
		input.AppType = models.AppMobile
	}
	if input.AppType != "" && input.AppType != models.AppMobile && input.AppType != models.AppWeb {
		return "Choose mobile app or website"
	}
	if input.Name == "" {
		return "Business name is mandatory"
	}
	if len([]rune(input.Name)) > 120 {
		return "Business name can be up to 120 characters"
	}
	if creating {
		if input.Code == "" {
			input.Code = slugify(input.Name)
		}
		if !businessCodePattern.MatchString(input.Code) {
			return "Code must be 2 to 40 lower-case letters, numbers or dashes, starting with a letter or number"
		}
	}
	if input.Country == "" {
		input.Country = "AE"
	}
	if !countryPattern.MatchString(input.Country) {
		return "Country must be a two-letter country code, such as AE"
	}
	if input.ContactEmail != "" && !regexp.MustCompile(config.EmailRegex).MatchString(input.ContactEmail) {
		return "Please enter a valid contact email"
	}
	if len([]rune(input.ContactName)) > 100 || len([]rune(input.ContactPhone)) > 30 || len([]rune(input.Address)) > 250 {
		return "Contact name, phone or address is too long"
	}
	return ""
}

// cleanLocale checks a currency and time zone, filling in the defaults.
func cleanLocale(currency, timezone *string) string {
	*currency = strings.ToUpper(strings.TrimSpace(*currency))
	*timezone = strings.TrimSpace(*timezone)
	if *currency == "" {
		*currency = common.DefaultCurrency
	}
	if *timezone == "" {
		*timezone = common.DefaultTimezone
	}
	if _, ok := common.LookupCurrency(*currency); !ok {
		return "Currency " + *currency + " is not supported"
	}
	if _, err := common.LoadLocation(*timezone); err != nil {
		return "Time zone " + *timezone + " is not a valid time zone, such as Asia/Dubai"
	}
	return ""
}

func cleanProvisionInput(input *ProvisionInput) string {
	if message := cleanBusinessDetails(&input.BusinessDetailsInput, true); message != "" {
		return message
	}
	if message := cleanLocale(&input.Currency, &input.Timezone); message != "" {
		return message
	}
	input.TaxLabel = strings.TrimSpace(input.TaxLabel)
	input.TaxIDLabel = strings.TrimSpace(input.TaxIDLabel)
	input.InvoicePrefix = strings.ToUpper(strings.TrimSpace(input.InvoicePrefix))
	if input.TaxLabel == "" {
		input.TaxLabel = "VAT"
	}
	if input.TaxIDLabel == "" {
		input.TaxIDLabel = "TRN"
	}
	if input.InvoicePrefix == "" {
		input.InvoicePrefix = "INV"
	}
	if len([]rune(input.TaxLabel)) > 20 || len([]rune(input.TaxIDLabel)) > 20 {
		return "Tax name and tax number label can be up to 20 characters"
	}
	if message := cleanBrand(&input.Brand); message != "" {
		return message
	}
	if !invoicePrefixPattern.MatchString(input.InvoicePrefix) {
		return "Invoice prefix can have letters and numbers only, up to 10 characters"
	}
	if input.DemoDays != nil && !validDemoDays(*input.DemoDays) {
		return "Demo period: " + demoDaysMessage
	}
	input.Staff.Name = strings.Join(strings.Fields(input.Staff.Name), " ")
	input.Staff.Email = strings.ToLower(strings.TrimSpace(input.Staff.Email))
	input.Staff.Phone = strings.TrimSpace(input.Staff.Phone)
	if input.Staff.Name == "" || input.Staff.Email == "" {
		return "The first staff member's name and email are mandatory"
	}
	if len([]rune(input.Staff.Name)) > 100 {
		return "The first staff member's name can be up to 100 characters"
	}
	if !regexp.MustCompile(config.EmailRegex).MatchString(input.Staff.Email) {
		return "Please enter a valid email for the first staff member"
	}
	if input.Staff.Phone != "" && !regexp.MustCompile(config.PhoneRegex).MatchString(input.Staff.Phone) {
		return "The first staff member's phone number must be exactly 10 digits"
	}
	return ""
}

// ProvisionResult is the new business, its first staff member and their one-time password.
type ProvisionResult struct {
	Business models.Business `json:"business"`
	Staff    models.User     `json:"staff"`
	Password string          `json:"password"`
}

// provisionBusiness creates, in one transaction: the business, its settings, the default expense categories, its
// modules, the first staff member (user and membership, with a generated password) and the audit row. If any step
// fails nothing is kept.
func provisionBusiness(c echo.Context, input ProvisionInput) (ProvisionResult, error) {
	var result ProvisionResult
	password, err := common.GeneratePassword()
	if err != nil {
		return result, err
	}
	hash, err := common.HashPassword(password)
	if err != nil {
		return result, err
	}
	admin := auth.CurrentPlatformAdmin(c)
	err = config.DB.Transaction(func(tx *gorm.DB) error {
		var taken int64
		tx.Model(&models.Business{}).Where("code = ?", input.Code).Count(&taken) // scope: businesses is the platform's own table
		if taken > 0 {
			return errCodeTaken
		}
		if emailTaken(input.Staff.Email, 0) {
			return errEmailTaken
		}
		business := models.Business{
			Name: input.Name, Code: input.Code, Status: models.BusinessActive, ContactName: input.ContactName,
			ContactEmail: input.ContactEmail, ContactPhone: input.ContactPhone, Address: input.Address, Country: input.Country,
			Currency: input.Currency, Timezone: input.Timezone, AccessMode: models.AccessProduction, AppType: input.AppType, Brand: input.Brand,
		}
		if input.DemoDays != nil {
			end := demoEnd(time.Now(), *input.DemoDays)
			business.AccessMode, business.DemoExpiresAt = models.AccessDemo, &end
		}
		if admin.ID != 0 {
			id := admin.ID
			business.CreatedByAdmin = &id
		}
		if err := tx.Omit("logo").Create(&business).Error; err != nil { // scope: creates the business itself
			return err
		}
		setting := models.Setting{
			BusinessID: business.ID, InvoicePrefix: input.InvoicePrefix, InvoiceIncludeYear: true, InvoicePadding: 4, NextInvoiceNumber: 1,
			CompanyName: input.Name, CompanyAddress: input.Address, CompanyPhone: input.ContactPhone, CompanyEmail: input.ContactEmail,
			TaxLabel: input.TaxLabel, TaxIDLabel: input.TaxIDLabel,
		}
		if err := tx.Create(&setting).Error; err != nil { // scope: setting.BusinessID is the new business
			return err
		}
		active := true
		categories := make([]models.ExpenseCategory, 0, len(common.DefaultExpenseCategories))
		for _, name := range common.DefaultExpenseCategories {
			isActive := active
			categories = append(categories, models.ExpenseCategory{BusinessID: business.ID, Name: name, IsActive: &isActive})
		}
		if err := tx.Create(&categories).Error; err != nil { // scope: every category carries the new business
			return err
		}
		if err := provisionModules(tx, business.ID, input.Modules); err != nil {
			return err
		}
		user := models.User{Name: input.Staff.Name, Email: input.Staff.Email, Phone: input.Staff.Phone, PasswordHash: hash,
			Role: auth.RoleStaff, IsActive: &active}
		if err := createMember(tx, business.ID, &user, nil); err != nil {
			return err
		}
		result.Business, result.Staff, result.Password = business, user, password
		return WriteAudit(tx, c, AuditEntry{Action: AuditBusinessCreate, Business: &business, After: echo.Map{
			"business": business, "staff_user_id": user.ID, "staff_email": user.Email, "modules": input.Modules,
		}})
	})
	return result, err
}
