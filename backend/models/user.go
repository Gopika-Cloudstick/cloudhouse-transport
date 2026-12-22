package models

import "time"

type User struct {
	ID           uint   `json:"id" gorm:"primaryKey"`
	Name         string `json:"name"`
	Email        string `json:"email" gorm:"unique"`
	PasswordHash string `json:"-"`
	Role         string `json:"role"`
	Phone        string `json:"phone"`
	Address      string `json:"address"`
	City         string `json:"city"`
	PostalCode   string `json:"postal_code"`
	State        string `json:"state"`
	Country      string `json:"country"`
	IsActive     *bool  `json:"is_active"`
	// PasswordChangedAt changes on every password change/reset and signs out older sessions.
	PasswordChangedAt *time.Time `json:"-"`
	CreatedBy         *uint      `json:"-"`
	LastLoginAt       *time.Time `json:"-"`
	CreatedAt         time.Time  `json:"created_at"`
}
