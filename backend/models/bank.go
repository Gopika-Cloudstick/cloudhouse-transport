package models

import "time"

type Bank struct {
	ID         uint      `json:"id" gorm:"primaryKey"`
	BusinessID uint      `json:"-"`
	Name       string    `json:"name"`
	CreatedAt  time.Time `json:"created_at"`
}
