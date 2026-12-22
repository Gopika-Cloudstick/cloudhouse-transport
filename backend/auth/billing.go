package auth

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"time"

	"gorm.io/gorm"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
	"cloudhouse-transport/modules"
)

// BillingEnabled turns on the optional SaaS billing pack (SAAS_BILLING_ENABLED=true). While it is off, billing never
// limits or blocks anyone: no status gate, no plan limits, and the billing API answers 404.
var BillingEnabled bool

// LoadBillingFlag reads SAAS_BILLING_ENABLED once at startup.
func LoadBillingFlag() {
	BillingEnabled = strings.EqualFold(strings.TrimSpace(os.Getenv("SAAS_BILLING_ENABLED")), "true")
}

// LoadSubscription returns the business's subscription and its plan, if it has one.
func LoadSubscription(db *gorm.DB, businessID uint) (models.BusinessSubscription, models.Plan, bool) {
	var subscription models.BusinessSubscription
	var plan models.Plan
	if db.Where("business_id = ?", businessID).First(&subscription).Error != nil {
		return subscription, plan, false
	}
	if db.First(&plan, subscription.PlanID).Error != nil {
		return subscription, plan, false
	}
	return subscription, plan, true
}

// BillingAccessError is the message shown when billing blocks the business, or "". Only suspended and cancelled
// subscriptions block; a business without a subscription is never blocked.
func BillingAccessError(businessID uint) string {
	if !BillingEnabled {
		return ""
	}
	subscription, _, found := LoadSubscription(config.DB, businessID)
	if !found {
		return ""
	}
	switch subscription.Status {
	case models.SubscriptionSuspended:
		return "This business account is on hold because the subscription is unpaid. Please contact CloudHouse support."
	case models.SubscriptionCancelled:
		return "This business's CloudHouse subscription has ended. Please contact CloudHouse support."
	}
	return ""
}

// AccessError is why the business cannot be used right now (its own status first, then billing), or "".
func AccessError(business models.Business) string {
	if message := BusinessAccessError(business); message != "" {
		return message
	}
	return BillingAccessError(business.ID)
}

// PlanModules is the module keys a plan includes.
func PlanModules(plan models.Plan) map[string]bool {
	var keys []string
	_ = json.Unmarshal([]byte(plan.Modules), &keys)
	allowed := map[string]bool{}
	for _, key := range keys {
		allowed[key] = true
	}
	return allowed
}

// EffectiveModules is what the business can use: the modules it has on, limited to its plan's modules when billing
// is on. Core modules are always on. Turning a module off this way never deletes its data.
func EffectiveModules(businessID uint) map[string]bool {
	on := LoadModules(businessID)
	if !BillingEnabled {
		return on
	}
	_, plan, found := LoadSubscription(config.DB, businessID)
	if !found {
		return on
	}
	allowed := PlanModules(plan)
	stored := map[string]bool{}
	for key, value := range on {
		stored[key] = value && allowed[key]
	}
	return modules.Enabled(stored)
}

// SubscriptionInfo is what the app shows about the subscription (only while billing is on).
type SubscriptionInfo struct {
	Status    string     `json:"status"`
	PlanName  string     `json:"plan_name"`
	PeriodEnd *time.Time `json:"period_end"`
	GraceEnds *time.Time `json:"grace_ends"`
}

// Subscription returns the business's subscription summary, or nil when billing is off or there is none.
func Subscription(businessID uint) *SubscriptionInfo {
	if !BillingEnabled {
		return nil
	}
	subscription, plan, found := LoadSubscription(config.DB, businessID)
	if !found {
		return nil
	}
	info := &SubscriptionInfo{Status: subscription.Status, PlanName: plan.Name, PeriodEnd: subscription.PeriodEnd}
	if subscription.PeriodEnd != nil {
		grace := subscription.PeriodEnd.AddDate(0, 0, subscription.GraceDays)
		info.GraceEnds = &grace
	}
	return info
}

// StaffLimitError is the message when one more active user would go over the plan's limit, or "". db should be
// the transaction that adds or activates the user.
func StaffLimitError(db *gorm.DB, businessID uint) string {
	if !BillingEnabled {
		return ""
	}
	_, plan, found := LoadSubscription(db, businessID)
	if !found || plan.MaxStaff == nil {
		return ""
	}
	// one check at a time per business, so two users added at once cannot both take the last place; held until the
	// caller's transaction ends (NO KEY UPDATE does not block rows that only reference the business)
	var locked []uint
	if err := db.Raw("SELECT id FROM businesses WHERE id = ? FOR NO KEY UPDATE", businessID).Scan(&locked).Error; err != nil {
		return "Couldn't check the plan's user limit, please try again"
	}
	var active int64
	db.Table("business_memberships").Where("business_id = ? AND is_active = true", businessID).Count(&active)
	if active >= int64(*plan.MaxStaff) {
		return fmt.Sprintf("The %s plan allows up to %d active users. Deactivate a user or ask CloudHouse to change the plan.", plan.Name, *plan.MaxStaff)
	}
	return ""
}
