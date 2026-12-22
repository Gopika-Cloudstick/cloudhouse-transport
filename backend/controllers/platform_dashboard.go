package controllers

import (
	"net/http"
	"time"

	"github.com/labstack/echo/v4"

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

// PlatformDashboard is the console's front page: every figure is read from the database.
func PlatformDashboard(c echo.Context) error {
	var byStatus []struct {
		Status string `json:"status"`
		Count  int64  `json:"count"`
	}
	// scope: platform-wide figures across every business, for the platform console only
	config.DB.Table("businesses").Select("status, count(*) AS count").Group("status").Order("status").Scan(&byStatus)
	counts := map[string]int64{models.BusinessActive: 0, models.BusinessSuspended: 0, models.BusinessArchived: 0}
	var total int64
	for _, row := range byStatus {
		counts[row.Status] = row.Count
		total += row.Count
	}
	monthAgo := time.Now().UTC().AddDate(0, 0, -30)
	var totals struct {
		NewBusinesses   int64 `json:"new_businesses_30d"`
		Users           int64 `json:"users"`
		ActiveUsers     int64 `json:"active_users"`
		SignedIn30d     int64 `json:"signed_in_30d"`
		Invoices        int64 `json:"invoices"`
		InvoicesLast30d int64 `json:"invoices_30d"`
		Customers       int64 `json:"customers"`
		Expenses        int64 `json:"expenses"`
	}
	// scope: platform-wide counts (one number per table, no business data is returned)
	config.DB.Raw(`SELECT
		(SELECT count(*) FROM businesses WHERE created_at >= @since) AS new_businesses,
		(SELECT count(*) FROM business_memberships) AS users,
		(SELECT count(*) FROM business_memberships m JOIN users u ON u.id = m.user_id WHERE m.is_active AND u.is_active) AS active_users,
		(SELECT count(*) FROM users u JOIN business_memberships m ON m.user_id = u.id WHERE u.last_login_at >= @since) AS signed_in30d,
		(SELECT count(*) FROM invoices) AS invoices,
		(SELECT count(*) FROM invoices WHERE created_at >= @since) AS invoices_last30d,
		(SELECT count(*) FROM customers) AS customers,
		(SELECT count(*) FROM expenses) AS expenses`, map[string]interface{}{"since": monthAgo}).Scan(&totals)
	recent := []BusinessRow{}
	// scope: the console lists businesses across the platform
	config.DB.Table("businesses").Select(businessListSelect).Order("businesses.created_at DESC, businesses.id DESC").Limit(5).Scan(&recent)
	attention := []BusinessRow{}
	// scope: the console lists businesses across the platform
	config.DB.Table("businesses").Select(businessListSelect).Where("businesses.status = ?", models.BusinessSuspended).
		Order("businesses.status_changed_at DESC NULLS LAST").Limit(10).Scan(&attention)
	activity := []models.PlatformAudit{}
	config.DB.Order("created_at DESC, id DESC").Limit(10).Find(&activity) // scope: platform table
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": echo.Map{
		"businesses": echo.Map{"total": total, "by_status": counts}, "totals": totals,
		"recent_businesses": recent, "suspended_businesses": attention, "recent_activity": activity,
	}})
}
