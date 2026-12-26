package models

import (
	"time"

	"github.com/shopspring/decimal"
)

type Invoice struct {
	ID            uint            `json:"id" gorm:"primaryKey"`
	BusinessID    uint            `json:"-"`
	InvoiceNumber string          `json:"invoice_number"`
	CustomerID    uint            `json:"customer_id"`
	Customer      Customer        `json:"customer" gorm:"foreignKey:CustomerID"`
	VehicleID     *uint           `json:"vehicle_id"`
	Vehicle       *Vehicle        `json:"vehicle" gorm:"foreignKey:VehicleID"`
	Currency      string          `json:"currency"`
	IssueDate     time.Time       `json:"issue_date"`
	// DueDate is nil when none was agreed: the invoice then reads "Invoice on due" and never counts as overdue.
	DueDate       *time.Time      `json:"due_date"`
	PeriodFrom    *time.Time      `json:"period_from"`
	PeriodTo      *time.Time      `json:"period_to"`
	RefNumber     string          `json:"ref_number"`
	Attention     string          `json:"attention"`
	ProjectName   string          `json:"project_name"`
	PaymentTerms  string          `json:"payment_terms"`
	Subtotal      decimal.Decimal `json:"subtotal"`
	TaxTotal      decimal.Decimal `json:"tax_total"`
	// DeductionTotal is the sum of Deductions; Total = Subtotal + TaxTotal - DeductionTotal (the payable amount).
	DeductionTotal decimal.Decimal    `json:"deduction_total"`
	Total          decimal.Decimal    `json:"total"`
	PaidAmount     decimal.Decimal    `json:"paid_amount"`
	Status         string             `json:"status"`
	Notes          string             `json:"notes"`
	CancelledAt    *time.Time         `json:"cancelled_at"`
	CancelReason   string             `json:"cancel_reason"`
	ClosedAt       *time.Time         `json:"closed_at"`
	CloseNote      string             `json:"close_note"`
	WrittenOff     decimal.Decimal    `json:"written_off"`
	Items          []InvoiceItem      `json:"items" gorm:"foreignKey:InvoiceID"`
	Deductions     []InvoiceDeduction `json:"deductions" gorm:"foreignKey:InvoiceID"`
	Payments       []Payment          `json:"payments" gorm:"foreignKey:InvoiceID"`
	IsOverdue      bool               `json:"is_overdue" gorm:"-"`
	CreatedAt      time.Time          `json:"created_at"`
}

// InvoiceDeduction is an amount subtracted from the invoice total, with a description.
type InvoiceDeduction struct {
	ID          uint            `json:"id" gorm:"primaryKey"`
	InvoiceID   uint            `json:"invoice_id"`
	Description string          `json:"description"`
	Amount      decimal.Decimal `json:"amount"`
}

type InvoiceItem struct {
	ID              uint            `json:"id" gorm:"primaryKey"`
	InvoiceID       uint            `json:"invoice_id"`
	Description     string          `json:"description"`
	Quantity        decimal.Decimal `json:"quantity"`
	UnitPrice       decimal.Decimal `json:"unit_price"`
	DiscountPercent decimal.Decimal `json:"discount_percent"`
	TaxPercent      decimal.Decimal `json:"tax_percent"`
	// Amount is the taxable value: quantity x unit price, less the discount.
	Amount decimal.Decimal `json:"amount"`
}
