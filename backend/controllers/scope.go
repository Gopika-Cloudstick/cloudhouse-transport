package controllers

import (
	"errors"
	"time"

	"github.com/labstack/echo/v4"
	"gorm.io/gorm"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/common"
	"cloudhouse-transport/models"
)

// errNoBusiness stops a query that was about to run without a business: it would otherwise read every business.
var errNoBusiness = errors.New("query has no business")

// ForBusiness limits a query to one business's rows of table. Every query on a business table goes through it (the
// scope_ast_test checks this). businessID always comes from the server: the signed-in user's membership
// (businessOf) or, for the platform console, the business being managed. With businessID 0 the query fails instead
// of reading every business.
//
//	config.DB.Scopes(ForBusiness(businessID, "invoices")).First(&invoice, id)
func ForBusiness(businessID uint, table string) func(*gorm.DB) *gorm.DB {
	return func(db *gorm.DB) *gorm.DB {
		if businessID == 0 {
			_ = db.AddError(errNoBusiness)
			return db
		}
		return db.Where(table+".business_id = ?", businessID)
	}
}

// businessOf is the signed-in user's business (from the server-side membership, never from the request).
func businessOf(c echo.Context) uint {
	return auth.BusinessID(c)
}

// todayOf is today's date in the signed-in business's time zone.
func todayOf(c echo.Context) time.Time {
	return auth.Today(c)
}

// currencyOf is the signed-in business's currency code.
func currencyOf(c echo.Context) string {
	return auth.Currency(c)
}

// checkCurrency accepts the business's own currency; an empty value means the business currency.
func checkCurrency(c echo.Context, value *string) string {
	if *value == "" {
		*value = currencyOf(c)
	}
	if *value != currencyOf(c) {
		return "Currency must be " + currencyOf(c)
	}
	return ""
}

// todayIn is today's date in the business's time zone, for platform screens that work on a business by id.
func todayIn(business models.Business) time.Time {
	return common.TodayIn(common.MustLocation(business.Timezone))
}
