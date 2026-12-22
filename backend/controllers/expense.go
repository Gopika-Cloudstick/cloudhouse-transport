package controllers

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"

	"cloudhouse-transport/auth"
	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

var maxExpenseAmount = decimal.RequireFromString("999999999999.99")

var earliestExpenseDate = time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)

type ExpenseInput struct {
	ExpenseDate string          `json:"expense_date"`
	CategoryID  uint            `json:"category_id"`
	Description string          `json:"description"`
	Amount      decimal.Decimal `json:"amount"`
	Mode        string          `json:"mode"`
	BankName    string          `json:"bank_name"`
	Reference   string          `json:"reference"`
	Notes       string          `json:"notes"`
	// RemoveAttachmentIDs are attachments to take off the expense when it is updated
	RemoveAttachmentIDs []uint `json:"remove_attachment_ids"`
}

// ExpenseRow is an expense with the names shown in lists.
type ExpenseRow struct {
	models.Expense
	CategoryName    string `json:"category_name"`
	CreatedByName   string `json:"created_by_name"`
	CreatedByActive bool   `json:"created_by_active"`
	UpdatedByName   string `json:"updated_by_name"`
	AttachmentCount int64  `json:"attachment_count"`
	// Attachments is filled only when one expense is loaded, not in lists
	Attachments []models.ExpenseAttachment `json:"attachments,omitempty" gorm:"-"`
}

const expenseSelect = `expenses.*, expense_categories.name AS category_name, creator.name AS created_by_name,
	creator.is_active AS created_by_active, COALESCE(updater.name, '') AS updated_by_name,
	(SELECT COUNT(*) FROM expense_attachments WHERE expense_attachments.expense_id = expenses.id) AS attachment_count`

// ExpenseFilter narrows expenses. Every report (expense list, summary, dashboard) uses the same filter code, which
// always limits the rows to BusinessID. Today is the date in the business's time zone.
type ExpenseFilter struct {
	BusinessID uint
	Today      time.Time
	Currency   string
	From, To   *time.Time
	CategoryID int
	Mode       string
	Search     string
	CreatedBy  int
}

type AmountRow struct {
	Key    string          `json:"key"`
	Label  string          `json:"label"`
	Amount decimal.Decimal `json:"amount"`
	Count  int64           `json:"count"`
}

type SeriesRow struct {
	Period string          `json:"period"`
	Amount decimal.Decimal `json:"amount"`
}

// ExpenseSummary holds the figures of the expense page and the dashboard. Today/ThisWeek/ThisMonth are fixed
// calendar windows (Dubai date) and ignore the date range; Total, Count, ByCategory and ByMode follow the filter.
type ExpenseSummary struct {
	Total      decimal.Decimal `json:"total"`
	Count      int64           `json:"count"`
	Today      decimal.Decimal `json:"today"`
	ThisWeek   decimal.Decimal `json:"this_week"`
	ThisMonth  decimal.Decimal `json:"this_month"`
	ByCategory []AmountRow     `json:"by_category"`
	ByMode     []AmountRow     `json:"by_mode"`
}

func expenseQuery(db *gorm.DB) *gorm.DB {
	// scope: callers pass a scoped db or use applyExpenseFilter
	return db.Table("expenses").
		Joins("JOIN expense_categories ON expense_categories.business_id = expenses.business_id AND expense_categories.id = expenses.category_id").
		Joins("JOIN users AS creator ON creator.id = expenses.created_by").
		Joins("LEFT JOIN users AS updater ON updater.id = expenses.updated_by")
}

func applyExpenseFilter(query *gorm.DB, f ExpenseFilter) *gorm.DB {
	query = query.Scopes(ForBusiness(f.BusinessID, "expenses"))
	if f.Currency != "" {
		query = query.Where("expenses.currency = ?", f.Currency)
	}
	if f.From != nil {
		query = query.Where("expenses.expense_date >= ?", f.From.Format(dateLayout))
	}
	if f.To != nil {
		query = query.Where("expenses.expense_date <= ?", f.To.Format(dateLayout))
	}
	if f.CategoryID > 0 {
		query = query.Where("expenses.category_id = ?", f.CategoryID)
	}
	if PaymentModes[f.Mode] {
		query = query.Where("expenses.mode = ?", f.Mode)
	}
	if f.CreatedBy > 0 {
		query = query.Where("expenses.created_by = ?", f.CreatedBy)
	}
	if f.Search != "" {
		pattern := likePattern(f.Search)
		query = query.Where("(expenses.description ILIKE ? OR expenses.reference ILIKE ? OR expenses.notes ILIKE ?)", pattern, pattern, pattern)
	}
	return query
}

// expenseFilterFromQuery reads the filter from the query string. Staff without expense.view_all only ever see their own.
func expenseFilterFromQuery(c echo.Context) (ExpenseFilter, string) {
	f := ExpenseFilter{BusinessID: businessOf(c), Today: todayOf(c), Currency: currencyOf(c), Mode: c.QueryParam("mode"), Search: strings.TrimSpace(c.QueryParam("search"))}
	if from := c.QueryParam("from_date"); from != "" {
		date, err := ParseDate(from)
		if err != nil {
			return f, "From date is not valid"
		}
		f.From = &date
	}
	if to := c.QueryParam("to_date"); to != "" {
		date, err := ParseDate(to)
		if err != nil {
			return f, "To date is not valid"
		}
		f.To = &date
	}
	if f.From != nil && f.To != nil && f.To.Before(*f.From) {
		return f, "The end date cannot be before the start date"
	}
	f.CategoryID, _ = strconv.Atoi(c.QueryParam("category_id"))
	f.CreatedBy, _ = strconv.Atoi(c.QueryParam("created_by"))
	if !auth.Can(c, auth.PermExpenseViewAll) {
		f.CreatedBy = int(auth.CurrentUser(c).ID)
	}
	return f, ""
}

func sumExpenses(db *gorm.DB, f ExpenseFilter) (decimal.Decimal, int64, error) {
	var row struct {
		Total decimal.Decimal
		Count int64
	}
	// scope: applyExpenseFilter limits to f.BusinessID
	err := applyExpenseFilter(db.Table("expenses"), f).Select("COALESCE(SUM(expenses.amount), 0) AS total, COUNT(*) AS count").Scan(&row).Error
	return row.Total, row.Count, err
}

func weekStart(day time.Time) time.Time {
	offset := (int(day.Weekday()) + 6) % 7 // Monday = 0, like date_trunc('week')
	return day.AddDate(0, 0, -offset)
}

// expenseSummary is the one place expense totals are calculated, used by the expense summary and the dashboard.
func expenseSummary(db *gorm.DB, f ExpenseFilter) (ExpenseSummary, error) {
	summary := ExpenseSummary{ByCategory: []AmountRow{}, ByMode: []AmountRow{}}
	var err error
	if summary.Total, summary.Count, err = sumExpenses(db, f); err != nil {
		return summary, err
	}
	today := f.Today
	window := func(from time.Time) (decimal.Decimal, error) {
		w := f
		w.From, w.To = &from, &today
		total, _, err := sumExpenses(db, w)
		return total, err
	}
	if summary.Today, err = window(today); err != nil {
		return summary, err
	}
	if summary.ThisWeek, err = window(weekStart(today)); err != nil {
		return summary, err
	}
	if summary.ThisMonth, err = window(time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, time.UTC)); err != nil {
		return summary, err
	}
	// scope: applyExpenseFilter limits to f.BusinessID
	err = applyExpenseFilter(db.Table("expenses").Joins("JOIN expense_categories ON expense_categories.business_id = expenses.business_id AND expense_categories.id = expenses.category_id"), f).
		Select("CAST(expenses.category_id AS TEXT) AS key, expense_categories.name AS label, SUM(expenses.amount) AS amount, COUNT(*) AS count").
		Group("expenses.category_id, expense_categories.name").Order("amount DESC, label ASC").Scan(&summary.ByCategory).Error
	if err != nil {
		return summary, err
	}
	// scope: applyExpenseFilter limits to f.BusinessID
	err = applyExpenseFilter(db.Table("expenses"), f).
		Select("expenses.mode AS key, expenses.mode AS label, SUM(expenses.amount) AS amount, COUNT(*) AS count").
		Group("expenses.mode").Order("amount DESC").Scan(&summary.ByMode).Error
	if summary.ByCategory == nil {
		summary.ByCategory = []AmountRow{}
	}
	if summary.ByMode == nil {
		summary.ByMode = []AmountRow{}
	}
	return summary, err
}

// expenseSeries returns one row per day, week (Monday) or month between from and to, including empty periods.
func expenseSeries(db *gorm.DB, f ExpenseFilter, group string, from, to time.Time) ([]SeriesRow, error) {
	var rows []SeriesRow
	f.From, f.To = &from, &to
	// scope: applyExpenseFilter limits to f.BusinessID
	err := applyExpenseFilter(db.Table("expenses"), f).
		Select(fmt.Sprintf("to_char(date_trunc('%s', expenses.expense_date), 'YYYY-MM-DD') AS period, SUM(expenses.amount) AS amount", group)).
		Group("period").Order("period").Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	amounts := map[string]decimal.Decimal{}
	for _, row := range rows {
		amounts[row.Period] = row.Amount
	}
	step := func(t time.Time) time.Time { return t.AddDate(0, 0, 1) }
	start := from
	switch group {
	case "week":
		start = weekStart(from)
		step = func(t time.Time) time.Time { return t.AddDate(0, 0, 7) }
	case "month":
		start = time.Date(from.Year(), from.Month(), 1, 0, 0, 0, 0, time.UTC)
		step = func(t time.Time) time.Time { return t.AddDate(0, 1, 0) }
	}
	series := []SeriesRow{}
	for t := start; !t.After(to) && len(series) < 400; t = step(t) {
		key := t.Format(dateLayout)
		amount, ok := amounts[key]
		if !ok {
			amount = decimal.Zero
		}
		series = append(series, SeriesRow{Period: key, Amount: amount})
	}
	return series, nil
}

func cleanExpenseInput(input *ExpenseInput, today time.Time) (time.Time, string) {
	input.Description = strings.Join(strings.Fields(input.Description), " ")
	input.Reference = strings.TrimSpace(input.Reference)
	input.Notes = strings.TrimSpace(input.Notes)
	date, err := ParseDate(input.ExpenseDate)
	if err != nil {
		return date, "Expense date is required"
	}
	if date.After(today) {
		return date, "Expense date cannot be in the future"
	}
	if date.Before(earliestExpenseDate) {
		return date, "Expense date is too far in the past"
	}
	if input.CategoryID == 0 {
		return date, "Please choose a category"
	}
	if input.Description == "" {
		return date, "Description is required"
	}
	if len([]rune(input.Description)) > 200 {
		return date, "Description can be up to 200 characters"
	}
	if !input.Amount.GreaterThan(decimal.Zero) {
		return date, "Amount must be greater than 0"
	}
	if !input.Amount.Equal(input.Amount.Round(2)) {
		return date, "Amount can have at most 2 decimal places"
	}
	if input.Amount.GreaterThan(maxExpenseAmount) {
		return date, "Amount is too large"
	}
	if !PaymentModes[input.Mode] {
		return date, "Please choose a valid payment mode"
	}
	if len([]rune(input.Reference)) > 100 {
		return date, "Reference can be up to 100 characters"
	}
	if len([]rune(input.Notes)) > 500 {
		return date, "Notes can be up to 500 characters"
	}
	return date, ""
}

// expenseBank returns the saved bank name for modes that can carry a bank, like payments do. current is the bank the
// expense already has ("" for a new one): it can stay even when it has since been deleted from the list.
func expenseBank(businessID uint, input ExpenseInput, current string) (string, string) {
	requested := strings.Join(strings.Fields(input.BankName), " ")
	if requested == "" || !BankModes[input.Mode] {
		return "", ""
	}
	if strings.EqualFold(requested, current) {
		return current, ""
	}
	var bank models.Bank
	if err := config.DB.Scopes(ForBusiness(businessID, "banks")).Where("lower(name) = lower(?)", requested).First(&bank).Error; err != nil {
		return "", "The selected bank is not in the list. Please choose another bank"
	}
	return bank.Name, ""
}

func findExpenseRow(c echo.Context) (ExpenseRow, int, string) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		return ExpenseRow{}, http.StatusBadRequest, "Invalid expense"
	}
	return findExpenseRowByID(c, uint(id))
}

// findExpenseRowByID loads an expense the signed-in user may see (staff without expense.view_all: only their own).
func findExpenseRowByID(c echo.Context, id uint) (ExpenseRow, int, string) {
	var row ExpenseRow
	query := expenseQuery(config.DB.Scopes(ForBusiness(businessOf(c), "expenses"))).Select(expenseSelect).Where("expenses.id = ?", id)
	if !auth.Can(c, auth.PermExpenseViewAll) {
		query = query.Where("expenses.created_by = ?", auth.CurrentUser(c).ID)
	}
	if err := query.Take(&row).Error; err != nil {
		return row, http.StatusNotFound, "Expense not found"
	}
	row.Attachments = expenseAttachments(businessOf(c), row.ID)
	return row, 0, ""
}

func ListExpenses(c echo.Context) error {
	if !auth.Can(c, auth.PermExpenseViewAll) && !auth.Can(c, auth.PermExpenseViewOwn) {
		return auth.Forbidden(c)
	}
	page, limit := PageParams(c.QueryParam("page"), c.QueryParam("limit"))
	filter, message := expenseFilterFromQuery(c)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	var total int64
	rows := []ExpenseRow{}
	query := applyExpenseFilter(expenseQuery(config.DB), filter) // scope: applyExpenseFilter limits to filter.BusinessID
	query.Session(&gorm.Session{}).Count(&total)
	query = query.Select(expenseSelect).Order("expenses.expense_date DESC, expenses.id DESC")
	if page > 0 && limit > 0 {
		query = query.Limit(limit).Offset((page - 1) * limit)
	}
	if err := query.Scan(&rows).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't list the expenses"})
	}
	return c.JSON(http.StatusOK, echo.Map{
		"success": true,
		"message": echo.Map{"page": page, "limit": limit, "total": total, "total_pages": TotalPages(total, limit), "data": rows},
	})
}

func GetExpenseById(c echo.Context) error {
	if !auth.Can(c, auth.PermExpenseViewAll) && !auth.Can(c, auth.PermExpenseViewOwn) {
		return auth.Forbidden(c)
	}
	row, status, message := findExpenseRow(c)
	if message != "" {
		return c.JSON(status, echo.Map{"success": false, "error": message})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": row})
}

func CreateExpense(c echo.Context) error {
	if !auth.Can(c, auth.PermExpenseCreate) {
		return auth.Forbidden(c)
	}
	var input ExpenseInput
	var category models.ExpenseCategory
	files, message := bindExpenseRequest(c, &input)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	date, message := cleanExpenseInput(&input, todayOf(c))
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	businessID := businessOf(c)
	if err := config.DB.Scopes(ForBusiness(businessID, "expense_categories")).Where("id = ? AND is_active = true", input.CategoryID).First(&category).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "The selected category is not available. Please choose another"})
	}
	bankName, message := expenseBank(businessID, input, "")
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	user := auth.CurrentUser(c)
	expense := models.Expense{
		BusinessID: businessID, ExpenseDate: date, CategoryID: category.ID, Description: input.Description, Amount: input.Amount.Round(2), Currency: currencyOf(c),
		Mode: input.Mode, BankName: bankName, Reference: input.Reference, Notes: input.Notes, CreatedBy: user.ID,
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&expense).Error; err != nil { // scope: expense.BusinessID set above
			return err
		}
		message, err := saveExpenseAttachments(tx, businessID, expense.ID, user.ID, nil, files)
		if err == nil && message != "" {
			err = errors.New(message)
		}
		return err
	})
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to add the expense, please try again"})
	}
	row, _, _ := findExpenseRowByID(c, expense.ID)
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Expense added successfully", "data": row})
}

func UpdateExpense(c echo.Context) error {
	if !auth.Can(c, auth.PermExpenseEdit) {
		return auth.Forbidden(c)
	}
	var input ExpenseInput
	var category models.ExpenseCategory
	existing, status, message := findExpenseRow(c)
	if message != "" {
		return c.JSON(status, echo.Map{"success": false, "error": message})
	}
	files, message := bindExpenseRequest(c, &input)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	date, message := cleanExpenseInput(&input, todayOf(c))
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	// an inactive category can stay on an expense that already has it, but cannot be newly chosen
	businessID := businessOf(c)
	if err := config.DB.Scopes(ForBusiness(businessID, "expense_categories")).Where("id = ? AND (is_active = true OR id = ?)", input.CategoryID, existing.CategoryID).First(&category).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "The selected category is not available. Please choose another"})
	}
	bankName, message := expenseBank(businessID, input, existing.BankName)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	user := auth.CurrentUser(c)
	limitMessage := ""
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		err := tx.Scopes(ForBusiness(businessID, "expenses")).Model(&models.Expense{}).Where("id = ?", existing.ID).Updates(map[string]interface{}{
			"expense_date": date.Format(dateLayout), "category_id": category.ID, "description": input.Description, "amount": input.Amount.Round(2),
			"mode": input.Mode, "bank_name": bankName, "reference": input.Reference, "notes": input.Notes,
			"updated_by": user.ID, "updated_at": gorm.Expr("NOW()"),
		}).Error
		if err != nil {
			return err
		}
		limitMessage, err = saveExpenseAttachments(tx, businessID, existing.ID, user.ID, input.RemoveAttachmentIDs, files)
		if err == nil && limitMessage != "" {
			err = errors.New(limitMessage)
		}
		return err
	})
	if limitMessage != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": limitMessage})
	}
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to update the expense, please try again"})
	}
	row, _, _ := findExpenseRow(c)
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Expense updated successfully", "data": row})
}

func DeleteExpense(c echo.Context) error {
	if !auth.Can(c, auth.PermExpenseDelete) {
		return auth.Forbidden(c)
	}
	existing, status, message := findExpenseRow(c)
	if message != "" {
		return c.JSON(status, echo.Map{"success": false, "error": message})
	}
	if err := config.DB.Scopes(ForBusiness(businessOf(c), "expenses")).Delete(&models.Expense{}, existing.ID).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Failed to delete the expense, please try again"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Expense deleted"})
}

// GetExpenseSummary returns the totals, the category-wise and payment-mode breakdowns and a day/week/month series
// for the same filter as the expense list.
func GetExpenseSummary(c echo.Context) error {
	if !auth.Can(c, auth.PermExpenseViewAll) {
		return auth.Forbidden(c)
	}
	filter, message := expenseFilterFromQuery(c)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	group := c.QueryParam("group")
	if group != "week" && group != "month" {
		group = "day"
	}
	summary, err := expenseSummary(config.DB, filter) // scope: applyExpenseFilter limits to filter.BusinessID
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't load the expense summary"})
	}
	to := filter.Today
	if filter.To != nil {
		to = *filter.To
	}
	from := map[string]time.Time{"day": to.AddDate(0, 0, -29), "week": weekStart(to).AddDate(0, 0, -7*11), "month": time.Date(to.Year(), to.Month(), 1, 0, 0, 0, 0, time.UTC).AddDate(0, -11, 0)}[group]
	if filter.From != nil {
		from = *filter.From
	}
	series, err := expenseSeries(config.DB, filter, group, from, to) // scope: applyExpenseFilter limits to filter.BusinessID
	if err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't load the expense summary"})
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": echo.Map{"summary": summary, "group": group, "series": series}})
}
