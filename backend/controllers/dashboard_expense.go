package controllers

import (
	"database/sql"
	"time"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// DashboardExpenses is the financial overview on the dashboard. Net balance is on a cash basis: money received
// (payments on invoices that are not cancelled, by payment date) minus expenses (by expense date), both in the period.
type DashboardExpenses struct {
	PeriodFrom       *string             `json:"period_from"`
	PeriodTo         *string             `json:"period_to"`
	Total            decimal.Decimal     `json:"total"`
	Count            int64               `json:"count"`
	Today            decimal.Decimal     `json:"today"`
	ThisMonth        decimal.Decimal     `json:"this_month"`
	ReceivedInPeriod decimal.Decimal     `json:"received_in_period"`
	Net              decimal.Decimal     `json:"net"`
	ByCategory       []AmountRow         `json:"by_category"`
	ByMode           []AmountRow         `json:"by_mode"`
	Monthly          []MonthlyExpenseRow `json:"monthly"`
	Recent           []ExpenseRow        `json:"recent"`
}

type MonthlyExpenseRow struct {
	Month    string          `json:"month"`
	Received decimal.Decimal `json:"received"`
	Expenses decimal.Decimal `json:"expenses"`
}

// Received uses the same rule as the existing "Billed vs received" chart: payments on invoices that are not cancelled.
const dashboardReceivedSQL = `SELECT COALESCE(SUM(p.amount), 0) AS amount FROM payments p JOIN invoices i ON i.business_id = p.business_id AND i.id = p.invoice_id
	WHERE p.business_id = @business AND i.currency = @currency AND i.status <> 'cancelled'
	AND (CAST(@from AS date) IS NULL OR p.paid_on >= CAST(@from AS date))
	AND (CAST(@to AS date) IS NULL OR p.paid_on <= CAST(@to AS date))`

const dashboardReceivedExpensesSQL = `SELECT to_char(m.month, 'YYYY-MM') AS month,
	COALESCE((SELECT SUM(p.amount) FROM payments p JOIN invoices i ON i.business_id = p.business_id AND i.id = p.invoice_id WHERE p.business_id = @business AND i.currency = @currency AND i.status <> 'cancelled' AND date_trunc('month', p.paid_on) = m.month), 0) AS received,
	COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.business_id = @business AND e.currency = @currency AND date_trunc('month', e.expense_date) = m.month), 0) AS expenses
	FROM generate_series(date_trunc('month', CAST(@today AS date)) - interval '5 months', date_trunc('month', CAST(@today AS date)), interval '1 month') AS m(month)
	ORDER BY m.month`

func dateArg(value *time.Time) interface{} {
	if value == nil {
		return nil
	}
	return value.Format(dateLayout)
}

// dashboardExpenses builds the financial overview for f.BusinessID, f.Currency and the optional f.From/f.To period.
func dashboardExpenses(db *gorm.DB, f ExpenseFilter) (DashboardExpenses, error) {
	currency, from, to := f.Currency, f.From, f.To
	result := DashboardExpenses{Monthly: []MonthlyExpenseRow{}, Recent: []ExpenseRow{}}
	if from != nil {
		text := from.Format(dateLayout)
		result.PeriodFrom = &text
	}
	if to != nil {
		text := to.Format(dateLayout)
		result.PeriodTo = &text
	}
	summary, err := expenseSummary(db, ExpenseFilter{BusinessID: f.BusinessID, Today: f.Today, Currency: currency, From: from, To: to})
	if err != nil {
		return result, err
	}
	result.Total, result.Count, result.Today, result.ThisMonth = summary.Total, summary.Count, summary.Today, summary.ThisMonth
	result.ByCategory, result.ByMode = summary.ByCategory, summary.ByMode
	// scope: both raw queries filter on @business
	args := []interface{}{sql.Named("business", f.BusinessID), sql.Named("currency", currency), sql.Named("from", dateArg(from)), sql.Named("to", dateArg(to))}
	var received struct{ Amount decimal.Decimal }
	// scope: raw SQL filters on @business
	if err := db.Raw(dashboardReceivedSQL, args...).Scan(&received).Error; err != nil {
		return result, err
	}
	result.ReceivedInPeriod = received.Amount
	result.Net = result.ReceivedInPeriod.Sub(result.Total)
	monthArgs := []interface{}{sql.Named("business", f.BusinessID), sql.Named("currency", currency), sql.Named("today", f.Today.Format(dateLayout))}
	// scope: raw SQL filters on @business
	if err := db.Raw(dashboardReceivedExpensesSQL, monthArgs...).Scan(&result.Monthly).Error; err != nil {
		return result, err
	}
	if err := expenseQuery(db.Scopes(ForBusiness(f.BusinessID, "expenses"))).Select(expenseSelect).Where("expenses.currency = ?", currency).
		Order("expenses.expense_date DESC, expenses.id DESC").Limit(5).Scan(&result.Recent).Error; err != nil {
		return result, err
	}
	if result.Monthly == nil {
		result.Monthly = []MonthlyExpenseRow{}
	}
	if result.Recent == nil {
		result.Recent = []ExpenseRow{}
	}
	return result, nil
}
