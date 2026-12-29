package models

import "time"

// Business statuses. Only an active business can sign in; suspended and archived businesses keep all their data.
const (
	BusinessActive    = "active"
	BusinessSuspended = "suspended"
	BusinessArchived  = "archived"
)

// Access modes. A demo business has an end date (DemoExpiresAt); after it its users are blocked until the console
// extends it or converts it to production.
const (
	AccessProduction = "production"
	AccessDemo       = "demo"
)

// App types: where a business uses CloudHouse Transport.
const (
	AppMobile = "mobile"
	AppWeb    = "web"
)

// Business is one transport company using the app. Every record a business owns carries its BusinessID.
type Business struct {
	ID              uint       `json:"id" gorm:"primaryKey"`
	Name            string     `json:"name"`
	Code            string     `json:"code"`
	Status          string     `json:"status"`
	StatusReason    string     `json:"status_reason"`
	StatusChangedAt *time.Time `json:"status_changed_at"`
	ContactName     string     `json:"contact_name"`
	ContactEmail    string     `json:"contact_email"`
	ContactPhone    string     `json:"contact_phone"`
	Address         string     `json:"address"`
	Country         string     `json:"country"`
	Currency        string     `json:"currency"`
	Timezone        string     `json:"timezone"`
	Logo            []byte     `json:"-"`
	LogoType        string     `json:"-"`
	LogoUpdatedAt   *time.Time `json:"logo_updated_at"`
	// Brand is the business's look (colours, logo presentation, letterhead, type); see brand.go.
	Brand               Brand      `json:"brand" gorm:"type:jsonb;default:'{}'"`
	DeletionRequestedAt *time.Time `json:"deletion_requested_at"`
	PurgeAfter          *time.Time `json:"purge_after"`
	AccessMode          string     `json:"access_mode" gorm:"default:production"`
	// AppType is how the business works: AppMobile (the app) or AppWeb (the website). Login-as follows it.
	AppType             string     `json:"app_type" gorm:"default:mobile"`
	DemoExpiresAt       *time.Time `json:"demo_expires_at"`
	CreatedByAdmin      *uint      `json:"-"`
	CreatedAt           time.Time  `json:"created_at"`
	UpdatedAt           time.Time  `json:"updated_at"`
}

// BusinessMembership says which business a user works in and with which role (always "mechanic", shown as Staff: the only business role since migration 0035).
type BusinessMembership struct {
	ID         uint      `json:"id" gorm:"primaryKey"`
	UserID     uint      `json:"user_id"`
	BusinessID uint      `json:"business_id"`
	Role       string    `json:"role"`
	IsActive   bool      `json:"is_active"`
	CreatedBy  *uint     `json:"-"`
	CreatedAt  time.Time `json:"created_at"`
}
