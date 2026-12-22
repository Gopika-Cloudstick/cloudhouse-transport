package models

import "time"

// Business statuses. Only an active business can sign in; suspended and archived businesses keep all their data.
const (
	BusinessActive    = "active"
	BusinessSuspended = "suspended"
	BusinessArchived  = "archived"
)

// Business is one transport company using the app. Every record a business owns carries its BusinessID.
type Business struct {
	ID                  uint       `json:"id" gorm:"primaryKey"`
	Name                string     `json:"name"`
	Code                string     `json:"code"`
	Status              string     `json:"status"`
	StatusReason        string     `json:"status_reason"`
	StatusChangedAt     *time.Time `json:"status_changed_at"`
	ContactName         string     `json:"contact_name"`
	ContactEmail        string     `json:"contact_email"`
	ContactPhone        string     `json:"contact_phone"`
	Address             string     `json:"address"`
	Country             string     `json:"country"`
	Currency            string     `json:"currency"`
	Timezone            string     `json:"timezone"`
	Logo                []byte     `json:"-"`
	LogoType            string     `json:"-"`
	LogoUpdatedAt       *time.Time `json:"logo_updated_at"`
	DeletionRequestedAt *time.Time `json:"deletion_requested_at"`
	PurgeAfter          *time.Time `json:"purge_after"`
	CreatedByAdmin      *uint      `json:"-"`
	CreatedAt           time.Time  `json:"created_at"`
	UpdatedAt           time.Time  `json:"updated_at"`
}

// BusinessMembership says which business a user works in and with which role ("admin" or "mechanic").
type BusinessMembership struct {
	ID         uint      `json:"id" gorm:"primaryKey"`
	UserID     uint      `json:"user_id"`
	BusinessID uint      `json:"business_id"`
	Role       string    `json:"role"`
	IsActive   bool      `json:"is_active"`
	CreatedBy  *uint     `json:"-"`
	CreatedAt  time.Time `json:"created_at"`
}
