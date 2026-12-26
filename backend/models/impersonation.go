package models

import "time"

// Support session modes. A read session may only read; a write session may also change data, except what is always
// blocked (passwords and staff accounts).
const (
	SupportRead  = "read"
	SupportWrite = "write"
)

// ImpersonationSession is one login-as session of a platform admin in a business, as one of its members.
// CodeHash is never sent anywhere.
type ImpersonationSession struct {
	ID               uint       `json:"id" gorm:"primaryKey"`
	AdminID          uint       `json:"admin_id"`
	AdminEmail       string     `json:"admin_email"`
	AdminName        string     `json:"admin_name"`
	BusinessID       *uint      `json:"business_id"`
	BusinessName     string     `json:"business_name"`
	TargetUserID     *uint      `json:"target_user_id"`
	TargetName       string     `json:"target_name"`
	TargetEmail      string     `json:"target_email"`
	TargetRole       string     `json:"target_role"`
	Mode             string     `json:"mode"`
	Reason           string     `json:"reason"`
	WriteReason      string     `json:"write_reason"`
	CodeHash         string     `json:"-"`
	CodeExpiresAt    time.Time  `json:"code_expires_at"`
	CodeUsedAt       *time.Time `json:"code_used_at"`
	StartedAt        *time.Time `json:"started_at"`
	ExpiresAt        *time.Time `json:"expires_at"`
	EndedAt          *time.Time `json:"ended_at"`
	EndedBy          string     `json:"ended_by"`
	IP               string     `json:"ip"`
	UserAgent        string     `json:"-"`
	StartedIP        string     `json:"started_ip"`
	StartedUserAgent string     `json:"-"`
	CreatedAt        time.Time  `json:"created_at"`
}

// State is "pending" (code not used yet), "active", or "ended".
func (s ImpersonationSession) State(now time.Time) string {
	switch {
	case s.EndedAt != nil:
		return "ended"
	case s.StartedAt == nil && now.After(s.CodeExpiresAt):
		return "ended"
	case s.StartedAt == nil:
		return "pending"
	case s.ExpiresAt != nil && now.After(*s.ExpiresAt):
		return "ended"
	}
	return "active"
}
