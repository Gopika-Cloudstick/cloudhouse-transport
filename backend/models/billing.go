package models

import (
	"time"

	"github.com/shopspring/decimal"
)

// Subscription statuses (optional billing pack). trial and active work normally, past_due works with a warning,
// suspended and cancelled block signing in. Separate from the business's own status (active/suspended/archived).
const (
	SubscriptionTrial     = "trial"
	SubscriptionActive    = "active"
	SubscriptionPastDue   = "past_due"
	SubscriptionSuspended = "suspended"
	SubscriptionCancelled = "cancelled"
)

// Plan is a price and what it includes: which modules can be used and how many active users.
type Plan struct {
	ID          uint            `json:"id" gorm:"primaryKey"`
	Name        string          `json:"name"`
	Description string          `json:"description"`
	Price       decimal.Decimal `json:"price"`
	Currency    string          `json:"currency"`
	Cycle       string          `json:"cycle"`
	TrialDays   int             `json:"trial_days"`
	GraceDays   int             `json:"grace_days"`
	MaxStaff    *int            `json:"max_staff"`
	Modules     RawJSON         `json:"modules" gorm:"type:jsonb"`
	IsActive    bool            `json:"is_active"`
	CreatedAt   time.Time       `json:"created_at"`
	UpdatedAt   time.Time       `json:"updated_at"`
}

// BusinessSubscription is a business's current plan and billing status.
type BusinessSubscription struct {
	ID           uint            `json:"id" gorm:"primaryKey"`
	BusinessID   uint            `json:"business_id"`
	PlanID       uint            `json:"plan_id"`
	Status       string          `json:"status"`
	Price        decimal.Decimal `json:"price"`
	Currency     string          `json:"currency"`
	Cycle        string          `json:"cycle"`
	StartsOn     time.Time       `json:"starts_on" gorm:"type:date"`
	PeriodEnd    *time.Time      `json:"period_end" gorm:"type:date"`
	GraceDays    int             `json:"grace_days"`
	StatusReason string          `json:"status_reason"`
	Notes        string          `json:"notes"`
	CreatedAt    time.Time       `json:"created_at"`
	UpdatedAt    time.Time       `json:"updated_at"`
}

// SubscriptionHistory is one change of plan or status.
type SubscriptionHistory struct {
	ID             uint      `json:"id" gorm:"primaryKey"`
	BusinessID     uint      `json:"business_id"`
	SubscriptionID uint      `json:"subscription_id"`
	Event          string    `json:"event"`
	PlanID         *uint     `json:"plan_id"`
	PlanName       string    `json:"plan_name"`
	FromStatus     string    `json:"from_status"`
	ToStatus       string    `json:"to_status"`
	Reason         string    `json:"reason"`
	AdminEmail     string    `json:"admin_email"`
	CreatedAt      time.Time `json:"created_at"`
}

func (SubscriptionHistory) TableName() string { return "business_subscription_history" }

// Charge statuses.
const (
	ChargeDue       = "due"
	ChargePaid      = "paid"
	ChargeCancelled = "cancelled"
)

// BusinessCharge is an amount a business owes CloudHouse.
type BusinessCharge struct {
	ID             uint            `json:"id" gorm:"primaryKey"`
	BusinessID     uint            `json:"business_id"`
	SubscriptionID *uint           `json:"subscription_id"`
	Description    string          `json:"description"`
	Amount         decimal.Decimal `json:"amount"`
	Currency       string          `json:"currency"`
	DueOn          time.Time       `json:"due_on" gorm:"type:date"`
	Status         string          `json:"status"`
	CreatedByEmail string          `json:"created_by_email"`
	CreatedAt      time.Time       `json:"created_at"`
	PaidAt         *time.Time      `json:"paid_at"`
	CancelledAt    *time.Time      `json:"cancelled_at"`
	PaidAmount     decimal.Decimal `json:"paid_amount" gorm:"-"`
}

// BusinessPayment is money received for a charge, recorded by a platform admin (no payment provider).
type BusinessPayment struct {
	ID              uint            `json:"id" gorm:"primaryKey"`
	BusinessID      uint            `json:"business_id"`
	ChargeID        uint            `json:"charge_id"`
	Amount          decimal.Decimal `json:"amount"`
	PaidOn          time.Time       `json:"paid_on" gorm:"type:date"`
	Mode            string          `json:"mode"`
	Reference       string          `json:"reference"`
	RecordedByEmail string          `json:"recorded_by_email"`
	CreatedAt       time.Time       `json:"created_at"`
}
