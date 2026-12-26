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

	"cloudhouse-transport/config"
	"cloudhouse-transport/models"
)

type InvoiceItemInput struct {
	Description     string          `json:"description"`
	Quantity        decimal.Decimal `json:"quantity"`
	UnitPrice       decimal.Decimal `json:"unit_price"`
	DiscountPercent decimal.Decimal `json:"discount_percent"`
	TaxPercent      decimal.Decimal `json:"tax_percent"`
}

type InvoiceDeductionInput struct {
	Description string          `json:"description"`
	Amount      decimal.Decimal `json:"amount"`
}

type InvoiceInput struct {
	Deductions   []InvoiceDeductionInput `json:"deductions"`
	CustomerID   uint                    `json:"customer_id"`
	VehicleID    uint                    `json:"vehicle_id"`
	Currency     string                  `json:"currency"`
	IssueDate    string                  `json:"issue_date"`
	DueDate      string                  `json:"due_date"`
	PeriodFrom   string                  `json:"period_from"`
	PeriodTo     string                  `json:"period_to"`
	RefNumber    string                  `json:"ref_number"`
	Attention    string                  `json:"attention"`
	ProjectName  string                  `json:"project_name"`
	PaymentTerms string                  `json:"payment_terms"`
	Notes        string                  `json:"notes"`
	Items        []InvoiceItemInput      `json:"items"`
}

// invoiceDates holds the parsed dates of an invoice. The due date and the period are optional (nil when not given).
type invoiceDates struct {
	Issue                time.Time
	Due                  *time.Time
	PeriodFrom, PeriodTo *time.Time
}

func checkInvoiceInput(c echo.Context, input *InvoiceInput) (invoiceDates, string) {
	var dates invoiceDates
	input.Notes = strings.TrimSpace(input.Notes)
	input.RefNumber = strings.TrimSpace(input.RefNumber)
	input.Attention = strings.TrimSpace(input.Attention)
	input.ProjectName = strings.TrimSpace(input.ProjectName)
	input.PaymentTerms = strings.TrimSpace(input.PaymentTerms)
	if input.CustomerID == 0 {
		return dates, "Please select a customer"
	}
	if message := checkCurrency(c, &input.Currency); message != "" {
		return dates, message
	}
	issue, issueErr := ParseDate(input.IssueDate)
	if issueErr != nil {
		return dates, "Issue date is mandatory"
	}
	dates.Issue = issue
	if dueText := strings.TrimSpace(input.DueDate); dueText != "" {
		due, dueErr := ParseDate(dueText)
		if dueErr != nil {
			return dates, "Enter a valid due date, or leave it empty"
		}
		if due.Before(issue) {
			return dates, "Due date cannot be before the issue date"
		}
		dates.Due = &due
	}
	fromText, toText := strings.TrimSpace(input.PeriodFrom), strings.TrimSpace(input.PeriodTo)
	if fromText != "" || toText != "" {
		from, fromErr := ParseDate(fromText)
		to, toErr := ParseDate(toText)
		if fromErr != nil || toErr != nil {
			return dates, "Enter both the start and the end of the invoice period"
		}
		if to.Before(from) {
			return dates, "The invoice period cannot end before it starts"
		}
		dates.PeriodFrom, dates.PeriodTo = &from, &to
	}
	if len([]rune(input.RefNumber)) > 100 {
		return dates, "Ref number can be up to 100 characters"
	}
	if len([]rune(input.Attention)) > 150 {
		return dates, "Attention can be up to 150 characters"
	}
	if len([]rune(input.ProjectName)) > 150 {
		return dates, "Project name can be up to 150 characters"
	}
	if len([]rune(input.PaymentTerms)) > 200 {
		return dates, "Payment terms can be up to 200 characters"
	}
	return dates, ""
}

func buildInvoiceItems(inputs []InvoiceItemInput) ([]models.InvoiceItem, decimal.Decimal, decimal.Decimal, string) {
	items := make([]models.InvoiceItem, 0, len(inputs))
	subtotal := decimal.Zero
	taxTotal := decimal.Zero
	hundred := decimal.NewFromInt(100)
	for _, in := range inputs {
		description := strings.TrimSpace(in.Description)
		if description == "" {
			return nil, subtotal, taxTotal, "Every line needs a description"
		}
		if !in.Quantity.GreaterThan(decimal.Zero) {
			return nil, subtotal, taxTotal, "Quantity must be greater than 0"
		}
		// A negative unit price is allowed: it is a deduction line such as "Less: recovery of advance".
		if in.DiscountPercent.IsNegative() || in.DiscountPercent.GreaterThan(hundred) {
			return nil, subtotal, taxTotal, "Discount must be between 0 and 100 percent"
		}
		if !in.TaxPercent.IsZero() && !in.TaxPercent.Equal(decimal.NewFromInt(5)) {
			return nil, subtotal, taxTotal, "VAT rate must be 5% or 0%"
		}
		// amount is the taxable value: quantity x unit price, less the line discount.
		amount := in.Quantity.Mul(in.UnitPrice).Mul(hundred.Sub(in.DiscountPercent)).Div(hundred).Round(2)
		subtotal = subtotal.Add(amount)
		taxTotal = taxTotal.Add(amount.Mul(in.TaxPercent).Div(hundred).Round(2))
		items = append(items, models.InvoiceItem{
			Description: description, Quantity: in.Quantity.Round(2), UnitPrice: in.UnitPrice.Round(2),
			DiscountPercent: in.DiscountPercent.Round(2), TaxPercent: in.TaxPercent.Round(2), Amount: amount,
		})
	}
	if len(items) == 0 {
		return nil, subtotal, taxTotal, "Add at least one line item"
	}
	if subtotal.Add(taxTotal).IsNegative() {
		return nil, subtotal, taxTotal, "The invoice total cannot be negative"
	}
	// A zero total would be treated as already paid, so it is not a valid invoice.
	if !subtotal.Add(taxTotal).GreaterThan(decimal.Zero) {
		return nil, subtotal, taxTotal, "The invoice total must be greater than 0"
	}
	return items, subtotal, taxTotal, ""
}

// buildInvoiceDeductions validates the deductions and returns them with their sum. Amounts are positive numbers
// that are subtracted from the invoice total (subtotal + VAT).
func buildInvoiceDeductions(inputs []InvoiceDeductionInput, payable decimal.Decimal) ([]models.InvoiceDeduction, decimal.Decimal, string) {
	deductions := make([]models.InvoiceDeduction, 0, len(inputs))
	total := decimal.Zero
	for _, in := range inputs {
		description := strings.TrimSpace(in.Description)
		if description == "" {
			return nil, total, "Every deduction needs a description"
		}
		if len([]rune(description)) > 200 {
			return nil, total, "A deduction description can be up to 200 characters"
		}
		amount := in.Amount.Round(2)
		if !amount.GreaterThan(decimal.Zero) {
			return nil, total, "A deduction amount must be greater than 0"
		}
		total = total.Add(amount)
		deductions = append(deductions, models.InvoiceDeduction{Description: description, Amount: amount})
	}
	if len(deductions) > 0 && !total.LessThan(payable) {
		return nil, total, "Deductions must be less than the invoice total"
	}
	return deductions, total, ""
}

func saveDeductions(tx *gorm.DB, invoiceID uint, deductions []models.InvoiceDeduction) error {
	if len(deductions) == 0 {
		return nil
	}
	for i := range deductions {
		deductions[i].InvoiceID = invoiceID
	}
	// scope: deductions belong to an invoice of this business
	return tx.Create(&deductions).Error
}

func txFailure(c echo.Context, err error, fallback string) error {
	var txErr *TxError
	if errors.As(err, &txErr) {
		return c.JSON(txErr.Status, echo.Map{"success": false, "error": txErr.Message})
	}
	return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": fallback})
}

func CreateInvoice(c echo.Context) error {
	businessID := businessOf(c)
	today := todayOf(c)
	var input InvoiceInput
	var customer models.Customer
	var vehicle models.Vehicle
	var invoice models.Invoice
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	dates, message := checkInvoiceInput(c, &input)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	if err := config.DB.Scopes(ForBusiness(businessID, "customers")).Where("id = ? AND is_active = true", input.CustomerID).First(&customer).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Customer not found or inactive"})
	}
	if input.VehicleID == 0 {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Please select a vehicle"})
	}
	if err := config.DB.Scopes(ForBusiness(businessID, "vehicles")).Where("id = ? AND customer_id = ?", input.VehicleID, customer.ID).First(&vehicle).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "The selected vehicle does not belong to this customer"})
	}
	items, subtotal, taxTotal, message := buildInvoiceItems(input.Items)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	deductions, deductionTotal, message := buildInvoiceDeductions(input.Deductions, subtotal.Add(taxTotal))
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		number, err := NextInvoiceNumber(tx, businessID, today)
		if err != nil {
			return err
		}
		invoice = models.Invoice{
			BusinessID: businessID, InvoiceNumber: number, CustomerID: customer.ID, VehicleID: &vehicle.ID, Currency: input.Currency, IssueDate: dates.Issue, DueDate: dates.Due,
			PeriodFrom: dates.PeriodFrom, PeriodTo: dates.PeriodTo, RefNumber: input.RefNumber, Attention: input.Attention,
			ProjectName: input.ProjectName, PaymentTerms: input.PaymentTerms,
			Subtotal: subtotal, TaxTotal: taxTotal, DeductionTotal: deductionTotal, Total: subtotal.Add(taxTotal).Sub(deductionTotal), PaidAmount: decimal.Zero,
			Status: "unpaid", Notes: input.Notes,
		}
		if err := tx.Omit(clause.Associations).Create(&invoice).Error; err != nil { // scope: invoice.BusinessID set above
			return err
		}
		for i := range items {
			items[i].InvoiceID = invoice.ID
		}
		if err := tx.Create(&items).Error; err != nil { // scope: items belong to the invoice created above
			return err
		}
		return saveDeductions(tx, invoice.ID, deductions)
	})
	if err != nil {
		return txFailure(c, err, "Failed to create the invoice, please try again")
	}
	config.DB.Scopes(ForBusiness(businessID, "invoices")).Preload("Customer").Preload("Vehicle").Preload("Items", func(db *gorm.DB) *gorm.DB { return db.Order("id ASC") }).
		Preload("Deductions", func(db *gorm.DB) *gorm.DB { return db.Order("id ASC") }).First(&invoice, invoice.ID)
	MarkOverdue(&invoice, today)
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Invoice created successfully", "data": invoice})
}

func ListInvoices(c echo.Context) error {
	businessID := businessOf(c)
	today := todayOf(c)
	page, limit := PageParams(c.QueryParam("page"), c.QueryParam("limit"))
	search := strings.TrimSpace(c.QueryParam("search"))
	status := c.QueryParam("status")
	currency := c.QueryParam("currency")
	customerID := c.QueryParam("customer_id")
	fromDate := c.QueryParam("from_date")
	toDate := c.QueryParam("to_date")
	var invoices []models.Invoice
	var total int64
	query := config.DB.Scopes(ForBusiness(businessID, "invoices")).Model(&models.Invoice{}).
		Joins("JOIN customers ON customers.business_id = invoices.business_id AND customers.id = invoices.customer_id").
		Joins("LEFT JOIN vehicles ON vehicles.business_id = invoices.business_id AND vehicles.id = invoices.vehicle_id")
	if search != "" {
		pattern := "%" + search + "%"
		query = query.Where("(invoices.invoice_number ILIKE ? OR customers.name ILIKE ? OR customers.company ILIKE ? OR vehicles.vehicle_number ILIKE ?)", pattern, pattern, pattern, pattern)
	}
	if status == "overdue" {
		query = query.Where("invoices.status NOT IN ('paid', 'cancelled', 'closed') AND invoices.due_date < ?", today.Format(dateLayout))
	} else if status == "unpaid" || status == "partial" || status == "paid" || status == "cancelled" || status == "closed" {
		query = query.Where("invoices.status = ?", status)
	}
	if currency != "" && currency == currencyOf(c) {
		query = query.Where("invoices.currency = ?", currency)
	}
	if id, err := strconv.Atoi(customerID); err == nil && id > 0 {
		query = query.Where("invoices.customer_id = ?", id)
	}
	if from, err := ParseDate(fromDate); err == nil {
		query = query.Where("invoices.issue_date >= ?", from)
	}
	if to, err := ParseDate(toDate); err == nil {
		query = query.Where("invoices.issue_date <= ?", to)
	}
	query.Session(&gorm.Session{}).Count(&total)
	query = query.Order("invoices.issue_date DESC, invoices.id DESC")
	if page > 0 && limit > 0 {
		query = query.Limit(limit).Offset((page - 1) * limit)
	}
	if err := query.Select("invoices.*").Preload("Customer").Preload("Vehicle").Find(&invoices).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Couldn't list the invoices"})
	}
	for i := range invoices {
		MarkOverdue(&invoices[i], today)
	}
	return c.JSON(http.StatusOK, echo.Map{
		"success": true,
		"message": echo.Map{"page": page, "limit": limit, "total": total, "total_pages": TotalPages(total, limit), "data": invoices},
	})
}

func GetInvoiceById(c echo.Context) error {
	businessID := businessOf(c)
	today := todayOf(c)
	id, idErr := strconv.Atoi(c.Param("id"))
	var invoice models.Invoice
	if idErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid invoice"})
	}
	err := config.DB.Scopes(ForBusiness(businessID, "invoices")).Preload("Customer").Preload("Vehicle").
		Preload("Items", func(db *gorm.DB) *gorm.DB { return db.Order("id ASC") }).
		Preload("Deductions", func(db *gorm.DB) *gorm.DB { return db.Order("id ASC") }).
		Preload("Payments", func(db *gorm.DB) *gorm.DB { return db.Order("paid_on ASC, id ASC") }).
		First(&invoice, id).Error
	if err != nil {
		return c.JSON(http.StatusNotFound, echo.Map{"success": false, "error": "Invoice not found"})
	}
	MarkOverdue(&invoice, today)
	return c.JSON(http.StatusOK, echo.Map{"success": true, "data": invoice})
}

func UpdateInvoice(c echo.Context) error {
	businessID := businessOf(c)
	today := todayOf(c)
	id, idErr := strconv.Atoi(c.Param("id"))
	var input InvoiceInput
	var customer models.Customer
	var vehicle models.Vehicle
	var invoice models.Invoice
	if idErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid invoice"})
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	dates, message := checkInvoiceInput(c, &input)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	if err := config.DB.Scopes(ForBusiness(businessID, "customers")).Where("id = ?", input.CustomerID).First(&customer).Error; err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Customer not found"})
	}
	if input.VehicleID != 0 {
		if err := config.DB.Scopes(ForBusiness(businessID, "vehicles")).Where("id = ? AND customer_id = ?", input.VehicleID, customer.ID).First(&vehicle).Error; err != nil {
			return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "The selected vehicle does not belong to this customer"})
		}
	}
	items, subtotal, taxTotal, message := buildInvoiceItems(input.Items)
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	deductions, deductionTotal, message := buildInvoiceDeductions(input.Deductions, subtotal.Add(taxTotal))
	if message != "" {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": message})
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Scopes(ForBusiness(businessID, "invoices")).Clauses(clause.Locking{Strength: "UPDATE"}).First(&invoice, id).Error; err != nil {
			return &TxError{Status: http.StatusNotFound, Message: "Invoice not found"}
		}
		newTotal := subtotal.Add(taxTotal).Sub(deductionTotal)
		if invoice.Status == "cancelled" {
			return &TxError{Status: http.StatusConflict, Message: "A cancelled invoice cannot be edited. Reopen it first"}
		}
		if invoice.Status == "closed" {
			return &TxError{Status: http.StatusConflict, Message: "A closed invoice cannot be edited. Reopen it first"}
		}
		if invoice.Status != "unpaid" || invoice.PaidAmount.GreaterThan(decimal.Zero) {
			return &TxError{Status: http.StatusConflict, Message: "Only an unpaid invoice can be edited. A paid or partially paid invoice can be cancelled or deleted"}
		}
		// Older invoices have no vehicle; keep what they have unless the customer changes
		if input.VehicleID != 0 {
			invoice.VehicleID = &vehicle.ID
		} else if invoice.CustomerID != customer.ID {
			return &TxError{Status: http.StatusBadRequest, Message: "Please select a vehicle"}
		}
		invoice.CustomerID, invoice.Currency, invoice.IssueDate, invoice.DueDate = customer.ID, input.Currency, dates.Issue, dates.Due
		invoice.PeriodFrom, invoice.PeriodTo, invoice.RefNumber, invoice.Attention = dates.PeriodFrom, dates.PeriodTo, input.RefNumber, input.Attention
		invoice.ProjectName, invoice.PaymentTerms = input.ProjectName, input.PaymentTerms
		invoice.Subtotal, invoice.TaxTotal, invoice.DeductionTotal, invoice.Total, invoice.Notes = subtotal, taxTotal, deductionTotal, newTotal, input.Notes
		invoice.Status = InvoiceStatus(newTotal, invoice.PaidAmount)
		// scope: invoice items and deductions have no business_id; they are reached only through the invoice loaded above
		if err := tx.Where("invoice_id = ?", invoice.ID).Delete(&models.InvoiceItem{}).Error; err != nil {
			return err
		}
		if err := tx.Where("invoice_id = ?", invoice.ID).Delete(&models.InvoiceDeduction{}).Error; err != nil { // scope: see above
			return err
		}
		if err := tx.Scopes(ForBusiness(businessID, "invoices")).Omit(clause.Associations).Save(&invoice).Error; err != nil {
			return err
		}
		for i := range items {
			items[i].InvoiceID = invoice.ID
		}
		if err := tx.Create(&items).Error; err != nil { // scope: items belong to the invoice created above
			return err
		}
		return saveDeductions(tx, invoice.ID, deductions)
	})
	if err != nil {
		return txFailure(c, err, "Failed to update the invoice, please try again")
	}
	config.DB.Scopes(ForBusiness(businessID, "invoices")).Preload("Customer").Preload("Vehicle").Preload("Items", func(db *gorm.DB) *gorm.DB { return db.Order("id ASC") }).
		Preload("Deductions", func(db *gorm.DB) *gorm.DB { return db.Order("id ASC") }).First(&invoice, invoice.ID)
	MarkOverdue(&invoice, today)
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Invoice updated successfully", "data": invoice})
}

func DeleteInvoice(c echo.Context) error {
	businessID := businessOf(c)
	today := todayOf(c)
	id, idErr := strconv.Atoi(c.Param("id"))
	var invoice models.Invoice
	if idErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid invoice"})
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Scopes(ForBusiness(businessID, "invoices")).Clauses(clause.Locking{Strength: "UPDATE"}).First(&invoice, id).Error; err != nil {
			return &TxError{Status: http.StatusNotFound, Message: "Invoice not found"}
		}
		if err := tx.Scopes(ForBusiness(businessID, "payments")).Where("invoice_id = ?", invoice.ID).Delete(&models.Payment{}).Error; err != nil {
			return err
		}
		if err := tx.Scopes(ForBusiness(businessID, "invoices")).Delete(&invoice).Error; err != nil {
			return err
		}
		return ReleaseInvoiceNumber(tx, businessID, today)
	})
	if err != nil {
		return txFailure(c, err, "Failed to delete the invoice, please try again")
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Invoice deleted successfully"})
}

type CancelInput struct {
	Reason string `json:"reason"`
}

func CancelInvoice(c echo.Context) error {
	businessID := businessOf(c)
	id, idErr := strconv.Atoi(c.Param("id"))
	var input CancelInput
	var invoice models.Invoice
	if idErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid invoice"})
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	reason := strings.TrimSpace(input.Reason)
	if len(reason) > 200 {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "The reason can be up to 200 characters"})
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Scopes(ForBusiness(businessID, "invoices")).Clauses(clause.Locking{Strength: "UPDATE"}).First(&invoice, id).Error; err != nil {
			return &TxError{Status: http.StatusNotFound, Message: "Invoice not found"}
		}
		if invoice.Status == "cancelled" {
			return &TxError{Status: http.StatusConflict, Message: "This invoice is already cancelled"}
		}
		if invoice.Status == "closed" {
			return &TxError{Status: http.StatusConflict, Message: "A closed invoice cannot be cancelled. Reopen it first"}
		}
		return tx.Scopes(ForBusiness(businessID, "invoices")).Model(&invoice).Updates(map[string]interface{}{"status": "cancelled", "cancelled_at": time.Now().UTC(), "cancel_reason": reason}).Error
	})
	if err != nil {
		return txFailure(c, err, "Failed to cancel the invoice, please try again")
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Invoice cancelled"})
}

func ReopenInvoice(c echo.Context) error {
	businessID := businessOf(c)
	id, idErr := strconv.Atoi(c.Param("id"))
	var invoice models.Invoice
	if idErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid invoice"})
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Scopes(ForBusiness(businessID, "invoices")).Clauses(clause.Locking{Strength: "UPDATE"}).First(&invoice, id).Error; err != nil {
			return &TxError{Status: http.StatusNotFound, Message: "Invoice not found"}
		}
		if invoice.Status != "cancelled" && invoice.Status != "closed" {
			return &TxError{Status: http.StatusConflict, Message: "Only a cancelled or closed invoice can be reopened"}
		}
		return tx.Scopes(ForBusiness(businessID, "invoices")).Model(&invoice).Updates(map[string]interface{}{
			"status": InvoiceStatus(invoice.Total, invoice.PaidAmount), "cancelled_at": nil, "cancel_reason": "",
			"closed_at": nil, "close_note": "", "written_off": decimal.Zero,
		}).Error
	})
	if err != nil {
		return txFailure(c, err, "Failed to reopen the invoice, please try again")
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Invoice reopened"})
}

type CloseInput struct {
	Note string `json:"note"`
}

// CloseInvoice settles an invoice that will not be paid in full: the remaining balance is written off.
func CloseInvoice(c echo.Context) error {
	businessID := businessOf(c)
	id, idErr := strconv.Atoi(c.Param("id"))
	var input CloseInput
	var invoice models.Invoice
	if idErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid invoice"})
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	note := strings.TrimSpace(input.Note)
	if len(note) > 200 {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "The note can be up to 200 characters"})
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Scopes(ForBusiness(businessID, "invoices")).Clauses(clause.Locking{Strength: "UPDATE"}).First(&invoice, id).Error; err != nil {
			return &TxError{Status: http.StatusNotFound, Message: "Invoice not found"}
		}
		switch invoice.Status {
		case "cancelled":
			return &TxError{Status: http.StatusConflict, Message: "A cancelled invoice cannot be closed"}
		case "closed":
			return &TxError{Status: http.StatusConflict, Message: "This invoice is already closed"}
		}
		balance := invoice.Total.Sub(invoice.PaidAmount)
		if !balance.GreaterThan(decimal.Zero) {
			return &TxError{Status: http.StatusConflict, Message: "This invoice is already fully paid"}
		}
		if !invoice.PaidAmount.GreaterThan(decimal.Zero) {
			return &TxError{Status: http.StatusConflict, Message: "No payment recorded yet. Cancel the invoice instead, or record a payment first"}
		}
		return tx.Scopes(ForBusiness(businessID, "invoices")).Model(&invoice).Updates(map[string]interface{}{"status": "closed", "closed_at": time.Now().UTC(), "close_note": note, "written_off": balance}).Error
	})
	if err != nil {
		return txFailure(c, err, "Failed to close the invoice, please try again")
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Invoice closed"})
}
