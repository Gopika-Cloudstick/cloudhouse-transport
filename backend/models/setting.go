package models

import "time"

type Setting struct {
	// BusinessID is the key: one settings row per business (migration 0026; the old id column is gone since 0028).
	BusinessID          uint      `json:"-" gorm:"primaryKey;autoIncrement:false"`
	InvoicePrefix       string    `json:"invoice_prefix"`
	InvoiceIncludeYear  bool      `json:"invoice_include_year"`
	InvoicePadding      int       `json:"invoice_padding"`
	NextInvoiceNumber   int64     `json:"next_invoice_number"`
	CompanyName         string    `json:"company_name"`
	CompanyAddress      string    `json:"company_address"`
	CompanyPhone        string    `json:"company_phone"`
	CompanyEmail        string    `json:"company_email"`
	CompanyTRN          string    `json:"company_trn" gorm:"column:company_trn"`
	BankName            string    `json:"bank_name"`
	BankAccountName     string    `json:"bank_account_name"`
	BankAccountNo       string    `json:"bank_account_no"`
	BankIBAN            string    `json:"bank_iban" gorm:"column:bank_iban"`
	BankBranch          string    `json:"bank_branch"`
	BankSwift           string    `json:"bank_swift"`
	TaxLabel            string    `json:"tax_label"`
	TaxIDLabel          string    `json:"tax_id_label" gorm:"column:tax_id_label"`
	InvoiceFooterNote   string    `json:"invoice_footer_note"`
	DefaultPaymentTerms string    `json:"default_payment_terms"`
	UpdatedAt           time.Time `json:"updated_at"`
}
