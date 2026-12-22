package controllers

import (
	"fmt"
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

const paymentSelect = "payments.id, payments.invoice_id, invoices.invoice_number, COALESCE(NULLIF(customers.company, ''), customers.name) AS customer_name, invoices.currency, payments.amount, payments.paid_on, payments.mode, payments.bank_name, payments.reference, payments.notes"

type PaymentInput struct {
	Amount    decimal.Decimal `json:"amount"`
	PaidOn    string          `json:"paid_on"`
	Mode      string          `json:"mode"`
	BankName  string          `json:"bank_name"`
	Reference string          `json:"reference"`
	Notes     string          `json:"notes"`
}

type PaymentRow struct {
	ID            uint            `json:"id"`
	InvoiceID     uint            `json:"invoice_id"`
	InvoiceNumber string          `json:"invoice_number"`
	CustomerName  string          `json:"customer_name"`
	Currency      string          `json:"currency"`
	Amount        decimal.Decimal `json:"amount"`
	PaidOn        time.Time       `json:"paid_on"`
	Mode          string          `json:"mode"`
	BankName      string          `json:"bank_name"`
	Reference     string          `json:"reference"`
	Notes         string          `json:"notes"`
}

// paymentQuery lists payments with their invoice and customer. db must already be limited to one business
// (ForBusiness on "payments"); the joins follow the composite keys, so they stay inside that business.
func paymentQuery(db *gorm.DB) *gorm.DB {
	// scope: callers pass a db scoped with ForBusiness on payments
	return db.Table("payments").
		Joins("JOIN invoices ON invoices.business_id = payments.business_id AND invoices.id = payments.invoice_id").
		Joins("JOIN customers ON customers.business_id = invoices.business_id AND customers.id = invoices.customer_id")
}

func CreatePayment(c echo.Context) error {
	businessID := businessOf(c)
	invoiceID, idErr := strconv.Atoi(c.Param("invoice_id"))
	var input PaymentInput
	var invoice models.Invoice
	var payment models.Payment
	if idErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid invoice"})
	}
	if err := c.Bind(&input); err != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid input"})
	}
	amount := input.Amount.Round(2)
	paidOn, dateErr := ParseDate(input.PaidOn)
	if !amount.GreaterThan(decimal.Zero) {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Amount must be greater than 0"})
	}
	if !PaymentModes[input.Mode] {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Please choose a valid payment mode"})
	}
	// The bank is optional and only applies to the modes in BankModes (UPI, card, bank transfer); it must be one of the saved banks.
	bankName := ""
	if requested := strings.Join(strings.Fields(input.BankName), " "); requested != "" && BankModes[input.Mode] {
		var bank models.Bank
		if err := config.DB.Scopes(ForBusiness(businessID, "banks")).Where("lower(name) = lower(?)", requested).First(&bank).Error; err != nil {
			return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "The selected bank is not in the list. Please choose another bank"})
		}
		bankName = bank.Name
	}
	if dateErr != nil || paidOn.After(todayOf(c)) {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Payment date is required and cannot be in the future"})
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Scopes(ForBusiness(businessID, "invoices")).Clauses(clause.Locking{Strength: "UPDATE"}).First(&invoice, invoiceID).Error; err != nil {
			return &TxError{Status: http.StatusNotFound, Message: "Invoice not found"}
		}
		if invoice.Status == "cancelled" {
			return &TxError{Status: http.StatusConflict, Message: "This invoice is cancelled, so payments cannot be recorded"}
		}
		if invoice.Status == "closed" {
			return &TxError{Status: http.StatusConflict, Message: "This invoice is closed. Reopen it to record more payments"}
		}
		if paidOn.Format(dateLayout) < invoice.IssueDate.Format(dateLayout) {
			return &TxError{Status: http.StatusBadRequest, Message: "Payment date cannot be before the invoice date"}
		}
		balance := invoice.Total.Sub(invoice.PaidAmount)
		if !balance.GreaterThan(decimal.Zero) {
			return &TxError{Status: http.StatusConflict, Message: "This invoice is already fully paid"}
		}
		if amount.GreaterThan(balance) {
			return &TxError{Status: http.StatusBadRequest, Message: fmt.Sprintf("Amount is more than the balance due (%s %s)", invoice.Currency, balance.StringFixed(2))}
		}
		payment = models.Payment{
			BusinessID: businessID, InvoiceID: invoice.ID, Amount: amount, PaidOn: paidOn, Mode: input.Mode, BankName: bankName,
			Reference: strings.TrimSpace(input.Reference), Notes: strings.TrimSpace(input.Notes),
		}
		if err := tx.Create(&payment).Error; err != nil { // scope: payment.BusinessID set above
			return err
		}
		paid := invoice.PaidAmount.Add(amount)
		return tx.Scopes(ForBusiness(businessID, "invoices")).Model(&invoice).Updates(map[string]interface{}{"paid_amount": paid, "status": InvoiceStatus(invoice.Total, paid)}).Error
	})
	if err != nil {
		return txFailure(c, err, "Failed to record the payment, please try again")
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Payment recorded successfully", "data": payment})
}

func DeletePayment(c echo.Context) error {
	businessID := businessOf(c)
	id, idErr := strconv.Atoi(c.Param("id"))
	var payment models.Payment
	var invoice models.Invoice
	if idErr != nil {
		return c.JSON(http.StatusBadRequest, echo.Map{"success": false, "error": "Invalid payment"})
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Scopes(ForBusiness(businessID, "payments")).First(&payment, id).Error; err != nil {
			return &TxError{Status: http.StatusNotFound, Message: "Payment not found"}
		}
		if err := tx.Scopes(ForBusiness(businessID, "invoices")).Clauses(clause.Locking{Strength: "UPDATE"}).First(&invoice, payment.InvoiceID).Error; err != nil {
			return err
		}
		if invoice.Status == "closed" {
			return &TxError{Status: http.StatusConflict, Message: "This invoice is closed. Reopen it before removing payments"}
		}
		paid := invoice.PaidAmount.Sub(payment.Amount)
		if paid.IsNegative() {
			paid = decimal.Zero
		}
		if err := tx.Scopes(ForBusiness(businessID, "payments")).Delete(&payment).Error; err != nil {
			return err
		}
		status := InvoiceStatus(invoice.Total, paid)
		if invoice.Status == "cancelled" {
			status = "cancelled"
		}
		return tx.Scopes(ForBusiness(businessID, "invoices")).Model(&invoice).Updates(map[string]interface{}{"paid_amount": paid, "status": status}).Error
	})
	if err != nil {
		return txFailure(c, err, "Failed to delete the payment, please try again")
	}
	return c.JSON(http.StatusOK, echo.Map{"success": true, "message": "Payment deleted and the invoice balance restored"})
}
