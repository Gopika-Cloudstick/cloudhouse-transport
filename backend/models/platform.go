package models

import "time"

// RawJSON is a JSON document stored as text in a JSONB column and sent as JSON (not as a string).
type RawJSON string

func (r RawJSON) MarshalJSON() ([]byte, error) {
	if r == "" {
		return []byte("{}"), nil
	}
	return []byte(r), nil
}

// PlatformAdmin signs in to the platform console. Not a business user.
type PlatformAdmin struct {
	ID                uint       `json:"id" gorm:"primaryKey"`
	Name              string     `json:"name"`
	Email             string     `json:"email"`
	PasswordHash      string     `json:"-"`
	IsActive          bool       `json:"is_active"`
	PasswordChangedAt *time.Time `json:"-"`
	LastLoginAt       *time.Time `json:"last_login_at"`
	CreatedAt         time.Time  `json:"created_at"`
	UpdatedAt         time.Time  `json:"updated_at"`
}

// PlatformAudit is one platform action. Names are copied so the row still reads well after a purge.
type PlatformAudit struct {
	ID              uint      `json:"id" gorm:"primaryKey"`
	AdminID         *uint     `json:"admin_id"`
	AdminEmail      string    `json:"admin_email"`
	BusinessID      *uint     `json:"business_id"`
	BusinessName    string    `json:"business_name"`
	Action          string    `json:"action"`
	Reason          string    `json:"reason"`
	Detail          RawJSON   `json:"detail" gorm:"type:jsonb"`
	IP              string    `json:"ip"`
	UserAgent       string    `json:"user_agent"`
	ImpersonationID *uint     `json:"impersonation_id"`
	CreatedAt       time.Time `json:"created_at"`
}

func (PlatformAudit) TableName() string { return "platform_audit_log" }

// PlatformSetting is one platform-wide console setting (for example the default demo period), stored as text.
type PlatformSetting struct {
	Key       string    `json:"key" gorm:"primaryKey"`
	Value     string    `json:"value"`
	UpdatedBy *uint     `json:"-"`
	UpdatedAt time.Time `json:"updated_at"`
}
