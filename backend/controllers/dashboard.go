package controllers

import (
	"database/sql"
	"log"
	"net/http"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/shopspring/decimal"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

type DashboardTotals struct {
	TotalBilled       decimal.Decimal `json:"total_billed"`
	Received          decimal.Decimal `json:"received"`
	Outstanding       decimal.Decimal `json:"outstanding"`
	Overdue           decimal.Decimal `json:"overdue"`
	InvoiceCount      int64           `json:"invoice_count"`
	InvoicesThisMonth int64           `json:"invoices_this_month"`
}

type MonthlyRow struct {
	Month    string          `json:"month"`
	Billed   decimal.Decimal `json:"billed"`
	Received decimal.Decimal `json:"received"`
}

type ModeRow struct {
	Mode   string          `json:"mode"`
	Amount decimal.Decimal `json:"amount"`
	Count  int64           `json:"count"`
}

const dashboardTotalsSQL = `SELECT COALESCE(SUM(total), 0) AS total_billed,
	COALESCE(SUM(paid_amount), 0) AS received,
	COALESCE(SUM(total - paid_amount) FILTER (WHERE status <> 'closed'), 0) AS outstanding,
	COALESCE(SUM(total - paid_amount) FILTER (WHERE status NOT IN ('paid', 'cancelled', 'closed') AND due_date < @today), 0) AS overdue,
	COUNT(*) AS invoice_count,
	COUNT(*) FILTER (WHERE issue_date >= date_trunc('month', CAST(@today AS date))) AS invoices_this_month
	FROM invoices WHERE business_id = @business AND currency = @currency AND status <> 'cancelled'`

const dashboardMonthlySQL = `SELECT to_char(m.month, 'YYYY-MM') AS month,
	COALESCE((SELECT SUM(i.total) FROM invoices i WHERE i.business_id = @business AND i.currency = @currency AND i.status <> 'cancelled' AND date_trunc('month', i.issue_date) = m.month), 0) AS billed,
	COALESCE((SELECT SUM(p.amount) FROM payments p JOIN invoices i ON i.business_id = p.business_id AND i.id = p.invoice_id WHERE p.business_id = @business AND i.currency = @currency AND i.status <> 'cancelled' AND date_trunc('month', p.paid_on) = m.month), 0) AS received
	FROM generate_series(date_trunc('month', CAST(@today AS date)) - interval '5 months', date_trunc('month', CAST(@today AS date)), interval '1 month') AS m(month)
	ORDER BY m.month`

const dashboardModesSQL = `SELECT p.mode AS mode, SUM(p.amount) AS amount, COUNT(*) AS count
	FROM payments p JOIN invoices i ON i.business_id = p.business_id AND i.id = p.invoice_id
	WHERE p.business_id = @business AND i.currency = @currency AND i.status <> 'cancelled' GROUP BY p.mode ORDER BY amount DESC`

func GetDashboard(c echo.Context) error {
	businessID := businessOf(c)
	today := todayOf(c)
	currency := c.QueryParam("currency")
	var totals DashboardTotals
	var monthly []MonthlyRow
	var modes []ModeRow
	var recentInvoices []models.Invoice
	var recentPayments []PaymentRow
	var customerCount int64
	var activeCustomerCount int64
	if message := checkCurrency(c, &currency); message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	if businessID == 0 {
		return c.JSON(http.StatusUnauthorized, echo.Map{"success": false, "error": "Not found, Please check the login"})
	}
	// scope: every raw dashboard query filters on @business
	args := []interface{}{sql.Named("business", businessID), sql.Named("currency", currency), sql.Named("today", today.Format(dateLayout))}
	// scope: raw SQL filters on @business
	if err := config.DB.Raw(dashboardTotalsSQL, args...).Scan(&totals).Error; err != nil {
		log.Println("dashboard totals:", err)
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't load the dashboard totals"})
	}
	// scope: raw SQL filters on @business
	if err := config.DB.Raw(dashboardMonthlySQL, args...).Scan(&monthly).Error; err != nil {
		log.Println("dashboard monthly:", err)
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't load the monthly figures"})
	}
	// scope: raw SQL filters on @business
	if err := config.DB.Raw(dashboardModesSQL, args...).Scan(&modes).Error; err != nil {
		log.Println("dashboard modes:", err)
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't load the payment modes"})
	}
	config.DB.Scopes(ForBusiness(businessID, "customers")).Model(&models.Customer{}).Count(&customerCount)
	config.DB.Scopes(ForBusiness(businessID, "customers")).Model(&models.Customer{}).Where("is_active = true").Count(&activeCustomerCount)
	config.DB.Scopes(ForBusiness(businessID, "invoices")).Preload("Customer").Where("currency = ? AND status <> 'cancelled'", currency).Order("issue_date DESC, id DESC").Limit(5).Find(&recentInvoices)
	paymentQuery(config.DB.Scopes(ForBusiness(businessID, "payments"))).Select(paymentSelect).Where("invoices.currency = ? AND invoices.status <> 'cancelled'", currency).Order("payments.paid_on DESC, payments.id DESC").Limit(5).Scan(&recentPayments)
	for i := range recentInvoices {
		MarkOverdue(&recentInvoices[i], today)
	}
	// Financial overview (expenses and cash-basis net balance). The optional from_date/to_date apply only to this
	// block; the existing totals above stay all-time as before.
	var periodFrom, periodTo *time.Time
	if value := c.QueryParam("from_date"); value != "" {
		date, err := ParseDate(value)
		if err != nil {
			return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "From date is not valid"})
		}
		periodFrom = &date
	}
	if value := c.QueryParam("to_date"); value != "" {
		date, err := ParseDate(value)
		if err != nil {
			return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "To date is not valid"})
		}
		periodTo = &date
	}
	if periodFrom != nil && periodTo != nil && periodTo.Before(*periodFrom) {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "The end date cannot be before the start date"})
	}
	// Company-wide expenses and net balance are only for users who may see them; the others get null.
	var expenses *DashboardExpenses
	if auth.Can(c, auth.PermDashboardFinance) {
		result, err := dashboardExpenses(config.DB, ExpenseFilter{BusinessID: businessID, Today: today, Currency: currency, From: periodFrom, To: periodTo})
		if err != nil {
			log.Println("dashboard expenses:", err)
			return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't load the expense figures"})
		}
		expenses = &result
	}
	if monthly == nil {
		monthly = []MonthlyRow{}
	}
	if modes == nil {
		modes = []ModeRow{}
	}
	if recentPayments == nil {
		recentPayments = []PaymentRow{}
	}
	return c.JSON(http.StatusOK, echo.Map{
		"success": true,
		"data": echo.Map{
			"currency": currency, "totals": totals, "monthly": monthly, "modes": modes,
			"customer_count": customerCount, "active_customer_count": activeCustomerCount,
			"recent_invoices": recentInvoices, "recent_payments": recentPayments,
			"expenses": expenses,
		},
	})
}
