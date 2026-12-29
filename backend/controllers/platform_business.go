package controllers

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// BusinessRow is one business in the console list, with a few figures.
type BusinessRow struct {
	models.Business
	UserCount    int64      `json:"user_count"`
	InvoiceCount int64      `json:"invoice_count"`
	LastLoginAt  *time.Time `json:"last_login_at"`
	// The business's subscription (billing pack): whether it has one, the end of its current period and its price,
	// for the list's Subscription column ("AED 99.00 / month"); false / nil / 0 / "" without one.
	Subscribed            bool            `json:"subscribed"`
	SubscriptionPeriodEnd *time.Time      `json:"subscription_period_end"`
	SubscriptionPrice     decimal.Decimal `json:"subscription_price"`
	SubscriptionCurrency  string          `json:"subscription_currency"`
	SubscriptionCycle     string          `json:"subscription_cycle"`
	// What is still owed on due charges (the POS list's "… due" chip), in the charges' currency.
	BalanceDue      decimal.Decimal `json:"balance_due"`
	BalanceCurrency string          `json:"balance_currency"`
}

// loadBusiness reads the business named by :id (without its logo).
func loadBusiness(c echo.Context) (models.Business, bool) {
	var business models.Business
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		return business, false
	}
	return business, config.DB.Omit("logo").First(&business, id).Error == nil // scope: businesses is the platform's own table
}

func businessNotFound(c echo.Context) error {
	return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Business not found"})
}

// businessListSelect adds the figures; every sub-query is limited to the row's own business.
const businessListSelect = `businesses.id, businesses.name, businesses.code, businesses.status, businesses.status_reason,
	businesses.status_changed_at, businesses.contact_name, businesses.contact_email, businesses.contact_phone, businesses.address,
	businesses.country, businesses.currency, businesses.timezone, businesses.logo_updated_at, businesses.deletion_requested_at,
	businesses.purge_after, businesses.access_mode, businesses.app_type, businesses.demo_expires_at, businesses.created_at, businesses.updated_at,
	EXISTS (SELECT 1 FROM business_subscriptions s WHERE s.business_id = businesses.id) AS subscribed,
	(SELECT s.period_end FROM business_subscriptions s WHERE s.business_id = businesses.id) AS subscription_period_end,
	COALESCE((SELECT s.price FROM business_subscriptions s WHERE s.business_id = businesses.id), 0) AS subscription_price,
	COALESCE((SELECT s.currency FROM business_subscriptions s WHERE s.business_id = businesses.id), '') AS subscription_currency,
	COALESCE((SELECT s.cycle FROM business_subscriptions s WHERE s.business_id = businesses.id), '') AS subscription_cycle,
	(SELECT COALESCE(SUM(c.amount - COALESCE((SELECT SUM(p.amount) FROM business_payments p WHERE p.business_id = c.business_id AND p.charge_id = c.id), 0)), 0)
		FROM business_charges c WHERE c.business_id = businesses.id AND c.status = 'due') AS balance_due,
	(SELECT COALESCE(min(c.currency), '') FROM business_charges c WHERE c.business_id = businesses.id AND c.status = 'due') AS balance_currency,
	(SELECT count(*) FROM business_memberships m WHERE m.business_id = businesses.id AND m.is_active) AS user_count,
	(SELECT count(*) FROM invoices i WHERE i.business_id = businesses.id) AS invoice_count,
	(SELECT max(u.last_login_at) FROM users u JOIN business_memberships m ON m.user_id = u.id WHERE m.business_id = businesses.id) AS last_login_at`

// ListBusinesses lists businesses. By default archived ones are left out; status=archived or status=all shows them.
// mode=production or mode=demo lists one tab; the answer always counts both tabs (with the same status and search).
func ListBusinesses(c echo.Context) error {
	page, limit := PageParams(c.QueryParam("page"), c.QueryParam("limit"))
	if page < 1 || limit < 1 {
		page, limit = 1, 25
	}
	query := config.DB.Table("businesses") // scope: the platform lists every business
	switch status := c.QueryParam("status"); status {
	case "", "current":
		query = query.Where("businesses.status <> ?", models.BusinessArchived)
	case models.BusinessActive, models.BusinessSuspended, models.BusinessArchived:
		query = query.Where("businesses.status = ?", status)
	case "pending_deletion":
		query = query.Where("businesses.deletion_requested_at IS NOT NULL")
	case "all":
	default:
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Unknown status"})
	}
	if search := strings.TrimSpace(c.QueryParam("search")); search != "" {
		pattern := "%" + search + "%"
		query = query.Where("(businesses.name ILIKE ? OR businesses.code ILIKE ? OR businesses.contact_email ILIKE ? OR businesses.contact_name ILIKE ?)",
			pattern, pattern, pattern, pattern)
	}
	var production, demo int64
	query.Session(&gorm.Session{}).Where("businesses.access_mode = ?", models.AccessProduction).Count(&production)
	query.Session(&gorm.Session{}).Where("businesses.access_mode = ?", models.AccessDemo).Count(&demo)
	switch mode := c.QueryParam("mode"); mode {
	case "":
	case models.AccessProduction, models.AccessDemo:
		query = query.Where("businesses.access_mode = ?", mode)
	default:
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Unknown mode"})
	}
	var total int64
	query.Count(&total)
	rows := []BusinessRow{}
	err := query.Select(businessListSelect).Order("businesses.name ASC, businesses.id ASC").
		Limit(limit).Offset((page - 1) * limit).Scan(&rows).Error
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't list the businesses"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": echo.Map{
		"page": page, "limit": limit, "total": total, "total_pages": TotalPages(total, limit), "rows": rows,
		"counts": echo.Map{models.AccessProduction: production, models.AccessDemo: demo},
	}})
}

// BusinessStats are the figures on the business's overview in the console.
type BusinessStats struct {
	Users         int64      `json:"users"`
	ActiveUsers   int64      `json:"active_users"`
	Customers     int64      `json:"customers"`
	Invoices      int64      `json:"invoices"`
	Expenses      int64      `json:"expenses"`
	LastLoginAt   *time.Time `json:"last_login_at"`
	LastInvoiceAt *time.Time `json:"last_invoice_at"`
}

func businessStats(businessID uint) BusinessStats {
	var stats BusinessStats
	config.DB.Scopes(ForBusiness(businessID, "business_memberships")).Model(&models.BusinessMembership{}).Count(&stats.Users)
	config.DB.Scopes(ForBusiness(businessID, "business_memberships")).Model(&models.BusinessMembership{}).Where("is_active").Count(&stats.ActiveUsers)
	config.DB.Scopes(ForBusiness(businessID, "customers")).Model(&models.Customer{}).Count(&stats.Customers)
	config.DB.Scopes(ForBusiness(businessID, "invoices")).Model(&models.Invoice{}).Count(&stats.Invoices)
	config.DB.Scopes(ForBusiness(businessID, "expenses")).Model(&models.Expense{}).Count(&stats.Expenses)
	config.DB.Scopes(ForBusiness(businessID, "business_memberships")).Table("business_memberships").
		Joins("JOIN users ON users.id = business_memberships.user_id").Select("max(users.last_login_at)").Scan(&stats.LastLoginAt)
	config.DB.Scopes(ForBusiness(businessID, "invoices")).Model(&models.Invoice{}).Select("max(created_at)").Scan(&stats.LastInvoiceAt)
	return stats
}

// GetBusiness returns one business with its settings and figures.
func GetBusiness(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	setting, _ := loadSetting(business.ID)
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": echo.Map{
		"business": business, "settings": settingRow(setting, todayIn(business)), "stats": businessStats(business.ID),
		"modules": businessModuleStates(business.ID),
	}})
}

// CreateBusiness provisions a new business with its first staff member, whose password is returned once.
func CreateBusiness(c echo.Context) error {
	var input ProvisionInput
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	if message := cleanProvisionInput(&input); message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	if message := checkModuleSelection(input.Modules); message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	result, err := provisionBusiness(c, input)
	var billingProblem errBilling
	switch {
	case errors.As(err, &billingProblem):
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": billingProblem.message})
	case errors.Is(err, errCodeTaken):
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "A business with the code " + input.Code + " already exists"})
	case errors.Is(err, errEmailTaken):
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "A user with the email " + input.Staff.Email + " already exists"})
	case err != nil:
		if codeTaken(input.Code) {
			return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "A business with the code " + input.Code + " already exists"})
		}
		if emailTaken(input.Staff.Email, 0) {
			return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "A user with the email " + input.Staff.Email + " already exists"})
		}
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't create the business, nothing was saved. Please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Business created", "data": result})
}

func codeTaken(code string) bool {
	var count int64
	config.DB.Model(&models.Business{}).Where("code = ?", code).Count(&count) // scope: businesses is the platform's own table
	return count > 0
}

// UpdateBusiness edits a business's name and contact details. The code never changes.
func UpdateBusiness(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	var input BusinessDetailsInput
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	if message := cleanBusinessDetails(&input, false); message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	before := business
	changes := map[string]interface{}{
		"name": input.Name, "contact_name": input.ContactName, "contact_email": input.ContactEmail,
		"contact_phone": input.ContactPhone, "address": input.Address, "country": input.Country, "updated_at": time.Now().UTC(),
	}
	if input.AppType != "" {
		changes["app_type"] = input.AppType
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&models.Business{}).Where("id = ?", business.ID).Updates(changes).Error; err != nil { // scope: the business row itself
			return err
		}
		if err := tx.Omit("logo").First(&business, business.ID).Error; err != nil { // scope: the business row itself
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditBusinessUpdate, Business: &business, Before: before, After: business})
	})
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't save the business, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Business saved", "data": business})
}

// lifecycle moves a business between active, suspended and archived. Nothing is ever deleted: suspension and
// archiving only stop the business's users from signing in, and they can be undone.
type lifecycle struct {
	action  string
	from    []string
	to      string
	message string
}

var (
	suspendBusiness    = lifecycle{AuditBusinessSuspend, []string{models.BusinessActive}, models.BusinessSuspended, "Business suspended"}
	reactivateBusiness = lifecycle{AuditBusinessReactivate, []string{models.BusinessSuspended}, models.BusinessActive, "Business reactivated"}
	archiveBusiness    = lifecycle{AuditBusinessArchive, []string{models.BusinessActive, models.BusinessSuspended}, models.BusinessArchived, "Business archived"}
	restoreBusiness    = lifecycle{AuditBusinessRestore, []string{models.BusinessArchived}, models.BusinessActive, "Business restored"}
)

func SuspendBusiness(c echo.Context) error    { return changeBusinessStatus(c, suspendBusiness) }
func ReactivateBusiness(c echo.Context) error { return changeBusinessStatus(c, reactivateBusiness) }
func ArchiveBusiness(c echo.Context) error    { return changeBusinessStatus(c, archiveBusiness) }
func RestoreBusiness(c echo.Context) error    { return changeBusinessStatus(c, restoreBusiness) }

// ReasonInput is the reason a platform admin gives for a change that affects a business's users.
type ReasonInput struct {
	Reason string `json:"reason"`
}

func readReason(c echo.Context) (string, string) {
	var input ReasonInput
	if err := c.Bind(&input); err != nil {
		return "", "Invalid input"
	}
	reason := strings.Join(strings.Fields(input.Reason), " ")
	if len([]rune(reason)) < 5 {
		return "", "Please give a reason (at least 5 characters)"
	}
	if len([]rune(reason)) > 500 {
		return "", "The reason can be up to 500 characters"
	}
	return reason, ""
}

func changeBusinessStatus(c echo.Context, step lifecycle) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	reason, message := readReason(c)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	var conflict string
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		// lock the row so two admins cannot move the same business at once
		if err := tx.Omit("logo").Clauses(clause.Locking{Strength: "UPDATE"}).First(&business, business.ID).Error; err != nil { // scope: the business row itself
			return err
		}
		allowed := false
		for _, from := range step.from {
			allowed = allowed || business.Status == from
		}
		if !allowed {
			conflict = "This business is " + business.Status + ", so it cannot be changed this way"
			return errLifecycle
		}
		if step.to == models.BusinessActive && business.DeletionRequestedAt != nil {
			conflict = "This business is scheduled for deletion. Cancel the deletion first"
			return errLifecycle
		}
		before := echo.Map{"status": business.Status, "status_reason": business.StatusReason}
		now := time.Now().UTC()
		if err := tx.Model(&models.Business{}).Where("id = ?", business.ID).Updates(map[string]interface{}{ // scope: the business row itself
			"status": step.to, "status_reason": reason, "status_changed_at": now, "updated_at": now,
		}).Error; err != nil {
			return err
		}
		business.Status, business.StatusReason, business.StatusChangedAt = step.to, reason, &now
		// a business that cannot be used cannot be used through support sessions either
		if step.to != models.BusinessActive {
			if err := auth.EndSupportSessionsWhere(tx, auth.EndedByBusinessBlocked, "business_id = ?", business.ID); err != nil {
				return err
			}
		}
		return WriteAudit(tx, c, AuditEntry{Action: step.action, Business: &business, Reason: reason, Before: before,
			After: echo.Map{"status": step.to, "status_reason": reason}})
	})
	if errors.Is(err, errLifecycle) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": conflict})
	}
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't change the business, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": step.message, "data": business})
}

var errLifecycle = errors.New("lifecycle not allowed")
