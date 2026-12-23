package auth

import (
	"errors"
	"time"

	"github.com/labstack/echo/v4"

	"cloudhouse-transport/common"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
	"cloudhouse-transport/modules"
)

const (
	contextBusinessKey   = "auth_business"
	contextMembershipKey = "auth_membership"
	contextLocationKey   = "auth_location"
	contextModulesKey    = "auth_modules"
)

// ErrNoMembership means the account does not work in any (active) business.
var ErrNoMembership = errors.New("no active business membership")

// LoadMembership returns the user's active membership and its business. The business logo is not loaded.
// The business is returned whatever its status; BusinessAccessError says whether it may be used.
func LoadMembership(userID uint) (models.BusinessMembership, models.Business, error) {
	var membership models.BusinessMembership
	var business models.Business
	if err := config.DB.Where("user_id = ? AND is_active = true", userID).Order("id ASC").First(&membership).Error; err != nil {
		return membership, business, ErrNoMembership
	}
	if err := config.DB.Omit("logo").First(&business, membership.BusinessID).Error; err != nil {
		return membership, business, ErrNoMembership
	}
	return membership, business, nil
}

// BusinessAccessError is the message shown when the business cannot be used, or "" when it is active.
// Suspended and archived businesses keep all their data; only signing in and using the app are blocked.
func BusinessAccessError(business models.Business) string {
	switch {
	case business.DeletionRequestedAt != nil:
		return "This business account is scheduled for deletion. Please contact CloudHouse support."
	case business.Status == models.BusinessActive && DemoExpired(business, time.Now()):
		return "This demo account has ended. Please contact CloudHouse to continue."
	case business.Status == models.BusinessActive:
		return ""
	case business.Status == models.BusinessSuspended:
		return "This business account is suspended. Please contact CloudHouse support."
	case business.Status == models.BusinessArchived:
		return "This business account is closed. Please contact CloudHouse support."
	}
	return "This business account is not available. Please contact CloudHouse support."
}

// CurrentBusiness is the signed-in user's business, loaded by UserMiddleware or Require.
func CurrentBusiness(c echo.Context) models.Business {
	business, _ := c.Get(contextBusinessKey).(models.Business)
	return business
}

// BusinessID is the signed-in user's business. It always comes from the server (the membership), never from the
// request. It is 0 when there is no signed-in business user, which makes every scoped query fail.
func BusinessID(c echo.Context) uint {
	return CurrentBusiness(c).ID
}

// CurrentMembership is the signed-in user's membership.
func CurrentMembership(c echo.Context) models.BusinessMembership {
	membership, _ := c.Get(contextMembershipKey).(models.BusinessMembership)
	return membership
}

// Location is the signed-in business's time zone ("today", overdue invoices and the year in invoice numbers).
func Location(c echo.Context) *time.Location {
	if location, ok := c.Get(contextLocationKey).(*time.Location); ok && location != nil {
		return location
	}
	return common.MustLocation(common.DefaultTimezone)
}

// Today is today's date in the signed-in business's time zone.
func Today(c echo.Context) time.Time {
	return common.TodayIn(Location(c))
}

// Currency is the signed-in business's currency code.
func Currency(c echo.Context) string {
	if currency := CurrentBusiness(c).Currency; currency != "" {
		return currency
	}
	return common.DefaultCurrency
}

func setBusinessContext(c echo.Context, membership models.BusinessMembership, business models.Business) {
	c.Set(contextMembershipKey, membership)
	c.Set(contextBusinessKey, business)
	c.Set(contextLocationKey, common.MustLocation(business.Timezone))
	c.Set(contextModulesKey, EffectiveModules(business.ID))
}

// LoadModules reads which modules the business has on (see modules.Enabled).
func LoadModules(businessID uint) map[string]bool {
	var rows []struct {
		ModuleKey string
		Enabled   bool
	}
	config.DB.Table("business_modules").Select("module_key, enabled").Where("business_id = ?", businessID).Scan(&rows)
	stored := map[string]bool{}
	for _, row := range rows {
		stored[row.ModuleKey] = row.Enabled
	}
	return modules.Enabled(stored)
}

// EnabledModules is which modules the signed-in user's business has on.
func EnabledModules(c echo.Context) map[string]bool {
	on, _ := c.Get(contextModulesKey).(map[string]bool)
	if on == nil {
		return map[string]bool{}
	}
	return on
}

// ModuleOn reports whether the signed-in user's business has the module on.
func ModuleOn(c echo.Context, key string) bool {
	return EnabledModules(c)[key]
}

// DemoExpired says whether a demo business's end date has passed. A production business never expires.
func DemoExpired(business models.Business, now time.Time) bool {
	return business.AccessMode == models.AccessDemo && business.DemoExpiresAt != nil && !now.Before(*business.DemoExpiresAt)
}
