package models

import (
	"time"

	"github.com/shopspring/decimal"
)

type ExpenseCategory struct {
	ID         uint      `json:"id" gorm:"primaryKey"`
	BusinessID uint      `json:"-"`
	Name       string    `json:"name"`
	IsActive   *bool     `json:"is_active"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
}

type Expense struct {
	ID          uint            `json:"id" gorm:"primaryKey"`
	BusinessID  uint            `json:"-"`
	ExpenseDate time.Time       `json:"expense_date"`
	CategoryID  uint            `json:"category_id"`
	Description string          `json:"description"`
	Amount      decimal.Decimal `json:"amount"`
	Currency    string          `json:"currency"`
	Mode        string          `json:"mode"`
	BankName    string          `json:"bank_name"`
	Reference   string          `json:"reference"`
	Notes       string          `json:"notes"`
	CreatedBy   uint            `json:"created_by"`
	UpdatedBy   *uint           `json:"updated_by"`
	CreatedAt   time.Time       `json:"created_at"`
	UpdatedAt   time.Time       `json:"updated_at"`
}

// ExpenseAttachment is a receipt or bill attached to an expense. Data is never sent in JSON; it is downloaded separately.
type ExpenseAttachment struct {
	ID          uint      `json:"id" gorm:"primaryKey"`
	BusinessID  uint      `json:"-"`
	ExpenseID   uint      `json:"expense_id"`
	FileName    string    `json:"file_name"`
	ContentType string    `json:"content_type"`
	SizeBytes   int64     `json:"size_bytes"`
	Data        []byte    `json:"-"`
	UploadedBy  uint      `json:"uploaded_by"`
	CreatedAt   time.Time `json:"created_at"`
}
