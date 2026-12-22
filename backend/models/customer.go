package models

import "time"

type Customer struct {
	ID              uint      `json:"id" gorm:"primaryKey"`
	BusinessID      uint      `json:"-"`
	Name            string    `json:"name"`
	Company         string    `json:"company"`
	Phone           string    `json:"phone"`
	Email           string    `json:"email"`
	Address         string    `json:"address"`
	Country         string    `json:"country"`
	TaxID           string    `json:"tax_id"`
	DefaultCurrency string    `json:"default_currency"`
	Notes           string    `json:"notes"`
	IsActive        *bool     `json:"is_active"`
	CreatedAt       time.Time `json:"created_at"`
}
