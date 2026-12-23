package controllers

import (
	"encoding/json"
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
	"cloudhouse-transport/common"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
	"cloudhouse-transport/modules"
)

// Optional SaaS billing pack, on only with SAAS_BILLING_ENABLED=true. Plans say what a business may use (modules,
// active users); the subscription status says whether it may sign in. There is no payment provider: platform admins
// raise charges and record money received (bank transfer, cash, cheque). Nothing here takes or stores card details.

const (
	AuditPlanCreate            = "billing.plan_create"
	AuditPlanUpdate            = "billing.plan_update"
	AuditPlanDelete            = "billing.plan_delete"
	AuditSubscriptionAssign    = "billing.subscription_assign"
	AuditSubscriptionStatus    = "billing.subscription_status"
	AuditChargeCreate          = "billing.charge_create"
	AuditChargeCancel          = "billing.charge_cancel"
	AuditPaymentRecord         = "billing.payment_record"
	AuditSubscriptionAutomatic = "billing.subscription_automatic"
)

var subscriptionStatuses = map[string]bool{models.SubscriptionTrial: true, models.SubscriptionActive: true, models.SubscriptionPastDue: true,
	models.SubscriptionSuspended: true, models.SubscriptionCancelled: true}

var paymentModes = map[string]bool{"bank_transfer": true, "cash": true, "cheque": true, "other": true}

// RequireBilling answers 404 while the billing pack is off, so its API does not exist at all.
func RequireBilling(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		if !auth.BillingEnabled {
			return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Not found"})
		}
		return next(c)
	}
}

func init() {
	addMaintenanceTask("billing statuses", RunBillingStatuses)
	// a business's billing rows go with it when it is permanently deleted (children first)
	for _, table := range []string{"business_payments", "business_charges", "business_subscription_history", "business_subscriptions"} {
		table := table
		purgeExtraSteps = append(purgeExtraSteps, struct {
			table string
			run   func(tx *gorm.DB, businessID uint) (int64, error)
		}{table, func(tx *gorm.DB, businessID uint) (int64, error) {
			result := tx.Exec("DELETE FROM "+table+" WHERE business_id = ?", businessID) // scope: one business
			return result.RowsAffected, result.Error
		}})
	}
	exportTables = append(exportTables,
		exportTable{"subscription", `SELECT to_jsonb(t) FROM business_subscriptions t WHERE t.business_id = ?`},
		exportTable{"subscription_history", `SELECT to_jsonb(t) FROM business_subscription_history t WHERE t.business_id = ? ORDER BY t.id`},
		exportTable{"billing_charges", `SELECT to_jsonb(t) FROM business_charges t WHERE t.business_id = ? ORDER BY t.id`},
		exportTable{"billing_payments", `SELECT to_jsonb(t) FROM business_payments t WHERE t.business_id = ? ORDER BY t.id`},
	)
}

func badRequest(c echo.Context, message string) error {
	return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
}

// parseMoney reads an amount with at most 2 decimals.
func parseMoney(value string, allowZero bool) (decimal.Decimal, bool) {
	amount, err := decimal.NewFromString(strings.TrimSpace(value))
	if err != nil || amount.Exponent() < -2 || amount.GreaterThanOrEqual(decimal.New(1, 12)) {
		return amount, false
	}
	if amount.IsNegative() || (!allowZero && amount.IsZero()) {
		return amount, false
	}
	return amount, true
}

func parseDay(value string) (time.Time, bool) {
	day, err := time.Parse("2006-01-02", strings.TrimSpace(value))
	return day, err == nil
}

// PlanInput creates or edits a plan.
type PlanInput struct {
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Price       string   `json:"price"`
	Currency    string   `json:"currency"`
	Cycle       string   `json:"cycle"`
	TrialDays   int      `json:"trial_days"`
	GraceDays   int      `json:"grace_days"`
	MaxStaff    *int     `json:"max_staff"`
	Modules     []string `json:"modules"`
	IsActive    *bool    `json:"is_active"`
	// Optional, as in the POS console's plan editor: why the plan was added or changed, kept in the audit log.
	Reason string `json:"reason"`
}

// optionalReason tidies a reason that may be left empty (up to 500 characters).
func optionalReason(raw string) (string, string) {
	reason := strings.Join(strings.Fields(raw), " ")
	if len([]rune(reason)) > 500 {
		return "", "The reason can be up to 500 characters"
	}
	return reason, ""
}

func checkPlan(input PlanInput) (models.Plan, string) {
	plan := models.Plan{Name: strings.Join(strings.Fields(input.Name), " "), Description: strings.TrimSpace(input.Description),
		Currency: strings.ToUpper(strings.TrimSpace(input.Currency)), Cycle: input.Cycle, TrialDays: input.TrialDays, GraceDays: input.GraceDays,
		MaxStaff: input.MaxStaff, IsActive: input.IsActive == nil || *input.IsActive}
	price, ok := parseMoney(input.Price, true)
	switch {
	case len([]rune(plan.Name)) < 2 || len([]rune(plan.Name)) > 80:
		return plan, "The plan name must be 2 to 80 characters"
	case len([]rune(plan.Description)) > 500:
		return plan, "The description can be up to 500 characters"
	case !ok:
		return plan, "Enter a valid price (0 or more, up to 2 decimals)"
	case func() bool { _, known := common.LookupCurrency(plan.Currency); return !known }():
		return plan, "Choose a supported currency"
	case plan.Cycle != "monthly" && plan.Cycle != "yearly":
		return plan, "The billing cycle must be monthly or yearly"
	case plan.TrialDays < 0 || plan.TrialDays > 365:
		return plan, "The trial can be 0 to 365 days"
	case plan.GraceDays < 0 || plan.GraceDays > 90:
		return plan, "The grace period can be 0 to 90 days"
	case plan.MaxStaff != nil && (*plan.MaxStaff < 1 || *plan.MaxStaff > 10000):
		return plan, "The user limit must be at least 1 (leave it empty for no limit)"
	}
	plan.Price = price
	// the plan lists the modules it includes; core modules are always included
	choice, problem := modules.Normalize(input.Modules)
	if problem != "" {
		return plan, problem
	}
	raw, _ := json.Marshal(modules.Keys(choice))
	plan.Modules = models.RawJSON(raw)
	return plan, ""
}

// ListPlans lists every plan, active first.
func ListPlans(c echo.Context) error {
	plans := []models.Plan{}
	config.DB.Order("is_active DESC, lower(name) ASC").Find(&plans) // scope: platform table
	// how many businesses are on each plan (the POS console's "Businesses" column; a plan nobody is on can be deleted)
	counts := []struct {
		PlanID uint
		N      int64
	}{}
	config.DB.Model(&models.BusinessSubscription{}).Select("plan_id, count(*) AS n").Group("plan_id").Scan(&counts) // scope: platform-wide count per plan, no business data
	on := map[uint]int64{}
	for _, row := range counts {
		on[row.PlanID] = row.N
	}
	rows := make([]PlanRow, 0, len(plans))
	for _, plan := range plans {
		rows = append(rows, PlanRow{Plan: plan, Businesses: on[plan.ID]})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": rows})
}

// PlanRow is a plan in the plans list, with the number of businesses on it.
type PlanRow struct {
	models.Plan
	Businesses int64 `json:"businesses"`
}

var errPlanInUse = errors.New("plan in use")

// DeletePlan removes a plan that no business is on, with a reason. Past subscription history keeps the plan's name.
func DeletePlan(c echo.Context) error {
	var body struct {
		Reason string `json:"reason"`
	}
	if err := c.Bind(&body); err != nil {
		return badRequest(c, "Invalid input")
	}
	reason, message := cleanReason(body.Reason)
	if message != "" {
		return badRequest(c, message)
	}
	var plan models.Plan
	if config.DB.First(&plan, c.Param("pid")).Error != nil { // scope: platform table
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Plan not found"})
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		var used int64
		tx.Model(&models.BusinessSubscription{}).Where("plan_id = ?", plan.ID).Count(&used) // scope: platform-wide count of the plan's businesses
		if used > 0 {
			return errPlanInUse
		}
		if err := tx.Delete(&models.Plan{}, plan.ID).Error; err != nil { // scope: platform table
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditPlanDelete, Reason: reason, Before: plan})
	})
	if errors.Is(err, errPlanInUse) {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "Businesses are on this plan. Move them to another plan first."})
	}
	if err != nil {
		return badRequest(c, "Couldn't delete the plan")
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Plan deleted", "data": echo.Map{"id": plan.ID}})
}

// CreatePlan adds a plan.
func CreatePlan(c echo.Context) error {
	var input PlanInput
	if err := c.Bind(&input); err != nil {
		return badRequest(c, "Invalid input")
	}
	plan, message := checkPlan(input)
	if message != "" {
		return badRequest(c, message)
	}
	reason, message := optionalReason(input.Reason)
	if message != "" {
		return badRequest(c, message)
	}
	now := time.Now().UTC()
	plan.CreatedAt, plan.UpdatedAt = now, now
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&plan).Error; err != nil { // scope: platform table
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditPlanCreate, After: plan, Reason: reason})
	})
	if err != nil {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "A plan with this name already exists"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Plan created", "data": plan})
}

// UpdatePlan edits a plan. Prices of existing subscriptions do not change (they were copied when assigned); the
// modules and user limit apply to every business on the plan at once.
func UpdatePlan(c echo.Context) error {
	var before models.Plan
	if config.DB.First(&before, c.Param("pid")).Error != nil { // scope: platform table
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Plan not found"})
	}
	var input PlanInput
	if err := c.Bind(&input); err != nil {
		return badRequest(c, "Invalid input")
	}
	plan, message := checkPlan(input)
	if message != "" {
		return badRequest(c, message)
	}
	reason, message := optionalReason(input.Reason)
	if message != "" {
		return badRequest(c, message)
	}
	plan.ID, plan.CreatedAt, plan.UpdatedAt = before.ID, before.CreatedAt, time.Now().UTC()
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&models.Plan{}).Where("id = ?", plan.ID).Updates(map[string]interface{}{ // scope: platform table
			"name": plan.Name, "description": plan.Description, "price": plan.Price, "currency": plan.Currency, "cycle": plan.Cycle,
			"trial_days": plan.TrialDays, "grace_days": plan.GraceDays, "max_staff": plan.MaxStaff, "modules": plan.Modules,
			"is_active": plan.IsActive, "updated_at": plan.UpdatedAt,
		}).Error; err != nil {
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditPlanUpdate, Before: before, After: plan, Reason: reason})
	})
	if err != nil {
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": "A plan with this name already exists"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Plan saved", "data": plan})
}

// BillingOverview is a business's billing page.
type BillingOverview struct {
	Subscription *models.BusinessSubscription `json:"subscription"`
	Plan         *models.Plan                 `json:"plan"`
	History      []models.SubscriptionHistory `json:"history"`
	Charges      []models.BusinessCharge      `json:"charges"`
	Payments     []models.BusinessPayment     `json:"payments"`
	ActiveUsers  int64                        `json:"active_users"`
	Modules      []string                     `json:"effective_modules"`
}

func billingOverview(businessID uint) BillingOverview {
	overview := BillingOverview{History: []models.SubscriptionHistory{}, Charges: []models.BusinessCharge{}, Payments: []models.BusinessPayment{}}
	if subscription, plan, found := auth.LoadSubscription(config.DB, businessID); found {
		overview.Subscription, overview.Plan = &subscription, &plan
	}
	config.DB.Where("business_id = ?", businessID).Order("id DESC").Limit(100).Find(&overview.History)     // scope: one business
	config.DB.Where("business_id = ?", businessID).Order("due_on DESC, id DESC").Find(&overview.Charges)   // scope: one business
	config.DB.Where("business_id = ?", businessID).Order("paid_on DESC, id DESC").Find(&overview.Payments) // scope: one business
	paid := map[uint]decimal.Decimal{}
	for _, payment := range overview.Payments {
		paid[payment.ChargeID] = paid[payment.ChargeID].Add(payment.Amount)
	}
	for i := range overview.Charges {
		overview.Charges[i].PaidAmount = paid[overview.Charges[i].ID]
	}
	config.DB.Table("business_memberships").Where("business_id = ? AND is_active = true", businessID).Count(&overview.ActiveUsers) // scope: one business
	overview.Modules = modules.Keys(auth.EffectiveModules(businessID))
	return overview
}

// GetBusinessBilling shows a business's subscription, history, charges and payments.
func GetBusinessBilling(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": billingOverview(business.ID)})
}

// SubscriptionInput assigns or changes a business's plan.
type SubscriptionInput struct {
	PlanID    uint   `json:"plan_id"`
	Status    string `json:"status"`
	StartsOn  string `json:"starts_on"`
	PeriodEnd string `json:"period_end"`
	Notes     string `json:"notes"`
	Reason    string `json:"reason"`
}

func addHistory(tx *gorm.DB, subscription models.BusinessSubscription, event, planName, from, reason, adminEmail string) error {
	planID := subscription.PlanID
	return tx.Create(&models.SubscriptionHistory{BusinessID: subscription.BusinessID, SubscriptionID: subscription.ID, Event: event, // scope: the subscription's own business
		PlanID: &planID, PlanName: planName, FromStatus: from, ToStatus: subscription.Status, Reason: reason, AdminEmail: adminEmail,
		CreatedAt: time.Now().UTC()}).Error
}

// nextPeriodEnd is the end of the first period: the trial, or one billing cycle.
func nextPeriodEnd(start time.Time, status string, plan models.Plan) time.Time {
	if status == models.SubscriptionTrial {
		return start.AddDate(0, 0, plan.TrialDays)
	}
	if plan.Cycle == "yearly" {
		return start.AddDate(1, 0, 0)
	}
	return start.AddDate(0, 1, 0)
}

// AssignSubscription puts a business on a plan, or moves it to another plan (keeping its status).
func AssignSubscription(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	var input SubscriptionInput
	if err := c.Bind(&input); err != nil {
		return badRequest(c, "Invalid input")
	}
	reason := strings.Join(strings.Fields(input.Reason), " ")
	if len([]rune(reason)) < 5 || len([]rune(reason)) > 500 {
		return badRequest(c, "Please give a reason (5 to 500 characters)")
	}
	var plan models.Plan
	if input.PlanID == 0 || config.DB.First(&plan, input.PlanID).Error != nil { // scope: platform table
		return badRequest(c, "Choose a plan")
	}
	if !plan.IsActive {
		return badRequest(c, "This plan is no longer offered")
	}
	if len([]rune(input.Notes)) > 500 {
		return badRequest(c, "Notes can be up to 500 characters")
	}
	admin := auth.CurrentPlatformAdmin(c)
	var subscription models.BusinessSubscription
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Omit("logo").Clauses(clause.Locking{Strength: "UPDATE"}).First(&business, business.ID).Error; err != nil { // scope: the business row itself
			return err
		}
		existing, oldPlan, has := auth.LoadSubscription(tx, business.ID)
		now := time.Now().UTC()
		if has {
			// a change of plan: the new plan's price from now on, the same status and period
			before := existing
			existing.PlanID, existing.Price, existing.Currency, existing.Cycle, existing.GraceDays = plan.ID, plan.Price, plan.Currency, plan.Cycle, plan.GraceDays
			existing.Notes, existing.UpdatedAt = strings.TrimSpace(input.Notes), now
			if input.PeriodEnd != "" {
				end, ok := parseDay(input.PeriodEnd)
				if !ok || end.Before(existing.StartsOn) {
					return errBilling{"Enter a valid end of the period (on or after the start)"}
				}
				existing.PeriodEnd = &end
			}
			if err := tx.Save(&existing).Error; err != nil { // scope: the business's own subscription
				return err
			}
			subscription = existing
			if err := addHistory(tx, existing, "plan_changed", plan.Name, existing.Status, reason, admin.Email); err != nil {
				return err
			}
			return WriteAudit(tx, c, AuditEntry{Action: AuditSubscriptionAssign, Business: &business, Reason: reason,
				Before: echo.Map{"plan": oldPlan.Name, "price": before.Price, "period_end": before.PeriodEnd},
				After:  echo.Map{"plan": plan.Name, "price": existing.Price, "period_end": existing.PeriodEnd}})
		}
		status := input.Status
		if status == "" {
			status = models.SubscriptionActive
			if plan.TrialDays > 0 {
				status = models.SubscriptionTrial
			}
		}
		if status != models.SubscriptionTrial && status != models.SubscriptionActive {
			return errBilling{"A new subscription starts as a trial or active"}
		}
		start := common.TodayIn(time.UTC)
		if input.StartsOn != "" {
			day, ok := parseDay(input.StartsOn)
			if !ok {
				return errBilling{"Enter a valid start date"}
			}
			start = day
		}
		end := nextPeriodEnd(start, status, plan)
		if input.PeriodEnd != "" {
			day, ok := parseDay(input.PeriodEnd)
			if !ok || day.Before(start) {
				return errBilling{"Enter a valid end of the period (on or after the start)"}
			}
			end = day
		}
		subscription = models.BusinessSubscription{BusinessID: business.ID, PlanID: plan.ID, Status: status, Price: plan.Price, Currency: plan.Currency,
			Cycle: plan.Cycle, StartsOn: start, PeriodEnd: &end, GraceDays: plan.GraceDays, Notes: strings.TrimSpace(input.Notes), CreatedAt: now, UpdatedAt: now}
		if err := tx.Create(&subscription).Error; err != nil { // scope: subscription.BusinessID set above
			return err
		}
		if err := addHistory(tx, subscription, "assigned", plan.Name, "", reason, admin.Email); err != nil {
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditSubscriptionAssign, Business: &business, Reason: reason,
			After: echo.Map{"plan": plan.Name, "status": status, "price": plan.Price, "currency": plan.Currency, "period_end": end}})
	})
	var refused errBilling
	if errors.As(err, &refused) {
		return badRequest(c, refused.message)
	}
	if err != nil {
		return badRequest(c, "Couldn't save the subscription, please try again")
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Subscription saved", "data": billingOverview(business.ID)})
}

type errBilling struct{ message string }

func (e errBilling) Error() string { return e.message }

// StatusInput changes a subscription's status, optionally with a new end of the period (a renewal).
type StatusInput struct {
	Status    string `json:"status"`
	PeriodEnd string `json:"period_end"`
	Reason    string `json:"reason"`
}

// SetSubscriptionStatus changes the billing status. Suspended and cancelled block signing in; open support sessions
// end at their next request.
func SetSubscriptionStatus(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	var input StatusInput
	if err := c.Bind(&input); err != nil {
		return badRequest(c, "Invalid input")
	}
	reason := strings.Join(strings.Fields(input.Reason), " ")
	if !subscriptionStatuses[input.Status] {
		return badRequest(c, "Choose a valid status")
	}
	if len([]rune(reason)) < 5 || len([]rune(reason)) > 500 {
		return badRequest(c, "Please give a reason (5 to 500 characters)")
	}
	admin := auth.CurrentPlatformAdmin(c)
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		var subscription models.BusinessSubscription
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("business_id = ?", business.ID).First(&subscription).Error; err != nil { // scope: one business
			return errBilling{"This business has no subscription. Assign a plan first"}
		}
		from := subscription.Status
		updates := map[string]interface{}{"status": input.Status, "status_reason": reason, "updated_at": time.Now().UTC()}
		if input.PeriodEnd != "" {
			end, ok := parseDay(input.PeriodEnd)
			if !ok || end.Before(subscription.StartsOn) {
				return errBilling{"Enter a valid end of the period (on or after the start)"}
			}
			updates["period_end"] = end
			subscription.PeriodEnd = &end
		}
		if (input.Status == models.SubscriptionActive || input.Status == models.SubscriptionTrial) && subscription.PeriodEnd != nil {
			utc := time.Now().UTC()
			if subscription.PeriodEnd.Before(time.Date(utc.Year(), utc.Month(), utc.Day(), 0, 0, 0, 0, time.UTC)) {
				return errBilling{"The period has already ended. Enter a new end of the period, or the business is moved back to past due at once"}
			}
		}
		if err := tx.Model(&subscription).Updates(updates).Error; err != nil { // scope: the business's own subscription
			return err
		}
		subscription.Status = input.Status
		var plan models.Plan
		tx.First(&plan, subscription.PlanID) // scope: platform table
		if err := addHistory(tx, subscription, "status_changed", plan.Name, from, reason, admin.Email); err != nil {
			return err
		}
		if input.Status == models.SubscriptionSuspended || input.Status == models.SubscriptionCancelled {
			if err := auth.EndSupportSessionsWhere(tx, auth.EndedByBusinessBlocked, "business_id = ?", business.ID); err != nil {
				return err
			}
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditSubscriptionStatus, Business: &business, Reason: reason,
			Before: echo.Map{"status": from}, After: echo.Map{"status": input.Status, "period_end": subscription.PeriodEnd}})
	})
	var refused errBilling
	if errors.As(err, &refused) {
		return badRequest(c, refused.message)
	}
	if err != nil {
		return badRequest(c, "Couldn't change the status, please try again")
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Status changed", "data": billingOverview(business.ID)})
}

// ChargeInput raises a charge.
type ChargeInput struct {
	Description string `json:"description"`
	Amount      string `json:"amount"`
	DueOn       string `json:"due_on"`
}

// CreateCharge records an amount the business owes, in its subscription's currency (or the business currency).
func CreateCharge(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	var input ChargeInput
	if err := c.Bind(&input); err != nil {
		return badRequest(c, "Invalid input")
	}
	description := strings.Join(strings.Fields(input.Description), " ")
	amount, ok := parseMoney(input.Amount, false)
	due, dueOK := parseDay(input.DueOn)
	switch {
	case len([]rune(description)) < 2 || len([]rune(description)) > 200:
		return badRequest(c, "The description must be 2 to 200 characters")
	case !ok:
		return badRequest(c, "Enter a valid amount (more than 0, up to 2 decimals)")
	case !dueOK:
		return badRequest(c, "Enter a valid due date")
	}
	admin := auth.CurrentPlatformAdmin(c)
	charge := models.BusinessCharge{BusinessID: business.ID, Description: description, Amount: amount, Currency: business.Currency, DueOn: due,
		Status: models.ChargeDue, CreatedByEmail: admin.Email, CreatedAt: time.Now().UTC()}
	if subscription, _, has := auth.LoadSubscription(config.DB, business.ID); has {
		id := subscription.ID
		charge.SubscriptionID, charge.Currency = &id, subscription.Currency
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Omit("PaidAmount").Create(&charge).Error; err != nil { // scope: charge.BusinessID set above
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditChargeCreate, Business: &business,
			After: echo.Map{"charge_id": charge.ID, "description": description, "amount": amount, "currency": charge.Currency, "due_on": input.DueOn}})
	})
	if err != nil {
		return badRequest(c, "Couldn't add the charge, please try again")
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Charge added", "data": billingOverview(business.ID)})
}

// loadCharge finds a charge of the business in the URL, locked for the change.
func loadCharge(tx *gorm.DB, businessID uint, id string) (models.BusinessCharge, bool) {
	var charge models.BusinessCharge
	chargeID, err := strconv.Atoi(id)
	if err != nil || chargeID <= 0 {
		return charge, false
	}
	err = tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("business_id = ? AND id = ?", businessID, chargeID).First(&charge).Error // scope: one business
	return charge, err == nil
}

// CancelCharge cancels a charge that has no payments.
func CancelCharge(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	reason, message := readReason(c)
	if message != "" {
		return badRequest(c, message)
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		charge, ok := loadCharge(tx, business.ID, c.Param("cid"))
		if !ok {
			return gorm.ErrRecordNotFound
		}
		var payments int64
		tx.Model(&models.BusinessPayment{}).Where("business_id = ? AND charge_id = ?", business.ID, charge.ID).Count(&payments) // scope: one business
		if charge.Status != models.ChargeDue || payments > 0 {
			return errBilling{"Only a due charge without payments can be cancelled"}
		}
		if err := tx.Model(&charge).Updates(map[string]interface{}{"status": models.ChargeCancelled, "cancelled_at": time.Now().UTC()}).Error; err != nil { // scope: the business's own charge
			return err
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditChargeCancel, Business: &business, Reason: reason, Extra: map[string]interface{}{"charge_id": charge.ID}})
	})
	return billingResult(c, err, business.ID, "Charge cancelled")
}

func billingResult(c echo.Context, err error, businessID uint, message string) error {
	var refused errBilling
	switch {
	case errors.Is(err, gorm.ErrRecordNotFound):
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Charge not found"})
	case errors.As(err, &refused):
		return c.JSON(http.StatusConflict, echo.Map{"success": false, "error": refused.message})
	case err != nil:
		return badRequest(c, "Couldn't save, please try again")
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": message, "data": billingOverview(businessID)})
}

// BillingPaymentInput records money received for a charge.
type BillingPaymentInput struct {
	Amount    string `json:"amount"`
	PaidOn    string `json:"paid_on"`
	Mode      string `json:"mode"`
	Reference string `json:"reference"`
}

// RecordPayment records money CloudHouse has actually received for a charge (bank transfer, cash, cheque). It is
// entered by an admin; nothing is charged to anyone. A fully paid charge becomes paid.
func RecordPayment(c echo.Context) error {
	business, found := loadBusiness(c)
	if !found {
		return businessNotFound(c)
	}
	var input BillingPaymentInput
	if err := c.Bind(&input); err != nil {
		return badRequest(c, "Invalid input")
	}
	amount, ok := parseMoney(input.Amount, false)
	paidOn, dayOK := parseDay(input.PaidOn)
	reference := strings.TrimSpace(input.Reference)
	switch {
	case !ok:
		return badRequest(c, "Enter a valid amount (more than 0, up to 2 decimals)")
	case !dayOK || paidOn.After(time.Now().UTC().AddDate(0, 0, 1)):
		return badRequest(c, "Enter the date the money was received (not in the future)")
	case !paymentModes[input.Mode]:
		return badRequest(c, "Choose how the money was received")
	case len([]rune(reference)) > 100:
		return badRequest(c, "The reference can be up to 100 characters")
	}
	admin := auth.CurrentPlatformAdmin(c)
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		charge, found := loadCharge(tx, business.ID, c.Param("cid"))
		if !found {
			return gorm.ErrRecordNotFound
		}
		if charge.Status != models.ChargeDue {
			return errBilling{"This charge is not due"}
		}
		var paid decimal.NullDecimal
		tx.Model(&models.BusinessPayment{}).Where("business_id = ? AND charge_id = ?", business.ID, charge.ID).Select("sum(amount)").Scan(&paid) // scope: one business
		remaining := charge.Amount.Sub(paid.Decimal)
		if amount.GreaterThan(remaining) {
			return errBilling{"The payment is more than the amount still due (" + remaining.StringFixed(2) + " " + charge.Currency + ")"}
		}
		payment := models.BusinessPayment{BusinessID: business.ID, ChargeID: charge.ID, Amount: amount, PaidOn: paidOn, Mode: input.Mode,
			Reference: reference, RecordedByEmail: admin.Email, CreatedAt: time.Now().UTC()}
		if err := tx.Create(&payment).Error; err != nil { // scope: payment.BusinessID set above
			return err
		}
		if amount.Equal(remaining) {
			if err := tx.Model(&charge).Updates(map[string]interface{}{"status": models.ChargePaid, "paid_at": time.Now().UTC()}).Error; err != nil { // scope: the business's own charge
				return err
			}
		}
		return WriteAudit(tx, c, AuditEntry{Action: AuditPaymentRecord, Business: &business,
			After: echo.Map{"charge_id": charge.ID, "payment_id": payment.ID, "amount": amount, "currency": charge.Currency, "mode": input.Mode, "paid_on": input.PaidOn}})
	})
	return billingResult(c, err, business.ID, "Payment recorded")
}

// RunBillingStatuses moves subscriptions on when their period ends (only while billing is on): trial or active past
// the end of the period becomes past due; past due beyond the grace period becomes suspended. Dates are UTC days.
func RunBillingStatuses(now time.Time) error {
	if !auth.BillingEnabled {
		return nil
	}
	utc := now.UTC()
	today := time.Date(utc.Year(), utc.Month(), utc.Day(), 0, 0, 0, 0, time.UTC)
	type move struct {
		to, condition, reason string
	}
	for _, step := range []move{
		{models.SubscriptionPastDue, "status IN ('trial', 'active') AND period_end < ?", "The period ended without a renewal"},
		{models.SubscriptionSuspended, "status = 'past_due' AND period_end + grace_days < ?", "Unpaid after the grace period"},
	} {
		var due []models.BusinessSubscription
		if err := config.DB.Where(step.condition, today).Find(&due).Error; err != nil { // scope: the platform checks every subscription
			return err
		}
		for _, subscription := range due {
			err := config.DB.Transaction(func(tx *gorm.DB) error {
				from := subscription.Status
				result := tx.Model(&models.BusinessSubscription{}).Where("id = ? AND status = ?", subscription.ID, from). // scope: one subscription
																		Updates(map[string]interface{}{"status": step.to, "status_reason": step.reason, "updated_at": time.Now().UTC()})
				if result.Error != nil || result.RowsAffected == 0 {
					return result.Error
				}
				subscription.Status = step.to
				var plan models.Plan
				tx.First(&plan, subscription.PlanID) // scope: platform table
				if err := addHistory(tx, subscription, "automatic", plan.Name, from, step.reason, ""); err != nil {
					return err
				}
				var business models.Business
				tx.Omit("logo").First(&business, subscription.BusinessID) // scope: the subscription's business
				id := subscription.BusinessID
				return writeSystemAudit(tx, AuditSubscriptionAutomatic, nil, "", &id, business.Name, step.reason,
					map[string]interface{}{"before": echo.Map{"status": from}, "after": echo.Map{"status": step.to}})
			})
			if err != nil {
				return err
			}
		}
	}
	return nil
}

// subscribeNewBusiness puts a business that is being created on a plan (POS's wizard picks the plan while creating):
// a trial when the plan has trial days, otherwise active, from today. Its history row says it came with the business;
// the creation itself is audited by the caller.
func subscribeNewBusiness(tx *gorm.DB, business models.Business, planID uint, adminEmail string) (string, error) {
	if !auth.BillingEnabled {
		return "", errBilling{"Billing is off on this server, so a business cannot be put on a plan"}
	}
	var plan models.Plan
	if tx.First(&plan, planID).Error != nil { // scope: platform table
		return "", errBilling{"Choose a plan"}
	}
	if !plan.IsActive {
		return "", errBilling{"This plan is no longer offered"}
	}
	status := models.SubscriptionActive
	if plan.TrialDays > 0 {
		status = models.SubscriptionTrial
	}
	now := time.Now().UTC()
	start := common.TodayIn(time.UTC)
	end := nextPeriodEnd(start, status, plan)
	subscription := models.BusinessSubscription{BusinessID: business.ID, PlanID: plan.ID, Status: status, Price: plan.Price, Currency: plan.Currency,
		Cycle: plan.Cycle, StartsOn: start, PeriodEnd: &end, GraceDays: plan.GraceDays, CreatedAt: now, UpdatedAt: now}
	if err := tx.Create(&subscription).Error; err != nil { // scope: subscription.BusinessID is the new business
		return "", err
	}
	return plan.Name, addHistory(tx, subscription, "assigned", plan.Name, "", "Chosen when the business was created", adminEmail)
}
