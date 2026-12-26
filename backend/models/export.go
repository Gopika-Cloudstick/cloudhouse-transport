package models

import "time"

// Export statuses. The background worker moves an export from pending to running to completed (or failed), and to
// expired once its file has been removed.
const (
	ExportPending   = "pending"
	ExportRunning   = "running"
	ExportCompleted = "completed"
	ExportFailed    = "failed"
	ExportExpired   = "expired"
)

// BusinessExport is one requested archive of a business's data. The file is in EXPORT_DIR under FileName.
type BusinessExport struct {
	ID               uint       `json:"id" gorm:"primaryKey"`
	BusinessID       *uint      `json:"business_id"`
	BusinessName     string     `json:"business_name"`
	BusinessCode     string     `json:"business_code"`
	Status           string     `json:"status"`
	Reason           string     `json:"reason"`
	RequestedBy      *uint      `json:"requested_by"`
	RequestedByEmail string     `json:"requested_by_email"`
	FileName         string     `json:"-"`
	SizeBytes        int64      `json:"size_bytes"`
	SHA256           string     `json:"sha256" gorm:"column:sha256"`
	Manifest         *RawJSON   `json:"manifest" gorm:"type:jsonb"`
	Error            string     `json:"error"`
	Attempts         int        `json:"attempts"`
	StartedAt        *time.Time `json:"started_at"`
	CompletedAt      *time.Time `json:"completed_at"`
	ExpiresAt        *time.Time `json:"expires_at"`
	DownloadedAt     *time.Time `json:"downloaded_at"`
	DownloadCount    int        `json:"download_count"`
	CreatedAt        time.Time  `json:"created_at"`
}

// Deletion statuses. scheduled → (waiting period) → confirmed → running → completed; scheduled or failed → cancelled.
const (
	DeletionScheduled = "scheduled"
	DeletionCancelled = "cancelled"
	DeletionConfirmed = "confirmed"
	DeletionRunning   = "running"
	DeletionCompleted = "completed"
	DeletionFailed    = "failed"
)

// BusinessDeletion is the record of a permanent deletion: who asked, who confirmed, when it ran and what it removed.
type BusinessDeletion struct {
	ID                uint       `json:"id" gorm:"primaryKey"`
	BusinessID        *uint      `json:"business_id"`
	DeletedBusinessID uint       `json:"deleted_business_id"`
	BusinessName      string     `json:"business_name"`
	BusinessCode      string     `json:"business_code"`
	Status            string     `json:"status"`
	Reason            string     `json:"reason"`
	ExportID          *uint      `json:"export_id"`
	RequestedBy       *uint      `json:"requested_by"`
	RequestedByEmail  string     `json:"requested_by_email"`
	RequestedAt       time.Time  `json:"requested_at"`
	PurgeAfter        time.Time  `json:"purge_after"`
	CancelledBy       *uint      `json:"cancelled_by"`
	CancelledByEmail  string     `json:"cancelled_by_email"`
	CancelledAt       *time.Time `json:"cancelled_at"`
	CancelReason      string     `json:"cancel_reason"`
	ConfirmedBy       *uint      `json:"confirmed_by"`
	ConfirmedByEmail  string     `json:"confirmed_by_email"`
	ConfirmedAt       *time.Time `json:"confirmed_at"`
	ConfirmExportID   *uint      `json:"confirm_export_id"`
	Attempts          int        `json:"attempts"`
	LastError         string     `json:"last_error"`
	StartedAt         *time.Time `json:"started_at"`
	CompletedAt       *time.Time `json:"completed_at"`
	Counts            *RawJSON   `json:"counts" gorm:"type:jsonb"`
}
