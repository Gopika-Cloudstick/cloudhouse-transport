package models

import "time"

type Vehicle struct {
	ID            uint      `json:"id" gorm:"primaryKey"`
	BusinessID    uint      `json:"-"`
	CustomerID    uint      `json:"customer_id"`
	VehicleNumber string    `json:"vehicle_number"`
	VehicleType   string    `json:"vehicle_type"`
	Model         string    `json:"model"`
	CreatedAt     time.Time `json:"created_at"`
}
