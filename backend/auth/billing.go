package auth

import (
	"os"
	"strings"
	"time"

	"gorm.io/gorm"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// BillingEnabled turns on the optional SaaS billing pack (SAAS_BILLING_ENABLED=true). While it is off, billing never
// blocks anyone: no status gate, and the billing API answers 404.
var BillingEnabled bool

// LoadBillingFlag reads SAAS_BILLING_ENABLED once at startup.
func LoadBillingFlag() {
	BillingEnabled = strings.EqualFold(strings.TrimSpace(os.Getenv("SAAS_BILLING_ENABLED")), "true")
}

// LoadSubscription returns the business's subscription, if it has one.
func LoadSubscription(db *gorm.DB, businessID uint) (models.BusinessSubscription, bool) {
	var subscription models.BusinessSubscription
	if db.Where("business_id = ?", businessID).First(&subscription).Error != nil { // scope: one business
		return subscription, false
	}
	return subscription, true
}

// BillingAccessError is the message shown when billing blocks the business, or "". Only suspended and cancelled
// subscriptions block; a business without a subscription is never blocked.
func BillingAccessError(businessID uint) string {
	if !BillingEnabled {
		return ""
	}
	subscription, found := LoadSubscription(config.DB, businessID)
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

// SubscriptionInfo is what the app shows about the subscription (only while billing is on).
type SubscriptionInfo struct {
	Status    string     `json:"status"`
	PeriodEnd *time.Time `json:"period_end"`
	GraceEnds *time.Time `json:"grace_ends"`
}

// Subscription returns the business's subscription summary, or nil when billing is off or there is none.
func Subscription(businessID uint) *SubscriptionInfo {
	if !BillingEnabled {
		return nil
	}
	subscription, found := LoadSubscription(config.DB, businessID)
	if !found {
		return nil
	}
	info := &SubscriptionInfo{Status: subscription.Status, PeriodEnd: subscription.PeriodEnd}
	if subscription.PeriodEnd != nil {
		grace := subscription.PeriodEnd.AddDate(0, 0, subscription.GraceDays)
		info.GraceEnds = &grace
	}
	return info
}
