package models

import (
	"time"

	"github.com/shopspring/decimal"
)

type Payment struct {
	ID         uint            `json:"id" gorm:"primaryKey"`
	BusinessID uint            `json:"-"`
	InvoiceID  uint            `json:"invoice_id"`
	Amount     decimal.Decimal `json:"amount"`
	PaidOn     time.Time       `json:"paid_on"`
	Mode       string          `json:"mode"`
	BankName   string          `json:"bank_name"`
	Reference  string          `json:"reference"`
	Notes      string          `json:"notes"`
	CreatedAt  time.Time       `json:"created_at"`
}
