import type { BusinessStatus } from "../api/types"

const labels: Record<BusinessStatus, string> = { active: "Active", suspended: "Suspended", archived: "Archived" }

// The kit's status chips (.sa-chip active / suspended / archived …).
export function StatusPill({ status }: { status: BusinessStatus }) {
	return <span className={`sa-chip ${status}`}>{labels[status] ?? status}</span>
}

export function ActivePill({ active }: { active: boolean }) {
	return <span className={`sa-chip ${active ? "active" : "inactive"}`}>{active ? "Active" : "Inactive"}</span>
}

/** Every business account is Staff. "admin" only appears in support sessions opened before migration 0035 made those
 * accounts Staff; they are the same people, so they read as Staff too. */
export function roleLabel(role: string): string {
	return role === "mechanic" || role === "admin" ? "Staff" : role
}

export function formatDateTime(value: string | null | undefined): string {
	if (!value) return "—"
	// the server sends UTC, with or without an offset (Z, +04:00 or -05:00)
	const date = new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : `${value}Z`)
	if (Number.isNaN(date.getTime())) return "—"
	return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
}

export function formatDate(value: string | null | undefined): string {
	if (!value) return "—"
	// a calendar day (DATE column, sent as midnight UTC) is shown as that day in every time zone
	const day = /^(\d{4})-(\d{2})-(\d{2})(T00:00:00(\.0+)?(Z|[+-]00:?00)?)?$/.exec(value)
	const date = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(value)
	return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(undefined, { dateStyle: "medium" })
}

const actionLabels: Record<string, string> = {
	"platform.login": "Signed in to the console",
	"platform.password_changed": "Changed console password",
	"business.create": "Created business",
	"business.update": "Edited business details",
	"business.suspend": "Suspended business",
	"business.reactivate": "Reactivated business",
	"business.archive": "Archived business",
	"business.restore": "Restored business",
	"business.settings": "Changed settings",
	"business.locale": "Changed currency or time zone",
	"business.logo": "Changed logo",
	"business.modules": "Changed modules",
	"user.create": "Added user",
	"user.update": "Edited user",
	"user.status": "Changed user access",
	"user.role": "Changed user role",
	"user.password_reset": "Reset user password",
	"impersonation.request": "Asked for a login-as code",
	"impersonation.start": "Started a support session",
	"impersonation.access": "Viewed in a support session",
	"impersonation.write": "Changed data in a support session",
	"impersonation.denied": "Refused in a support session",
	"impersonation.end": "Support session ended",
	"business.export_request": "Export requested",
	"business.export_completed": "Export ready",
	"business.export_failed": "Export failed",
	"business.export_download": "Export downloaded",
	"business.export_expired": "Export removed (expired)",
	"business.deletion_request": "Deletion scheduled",
	"business.deletion_cancel": "Deletion cancelled",
	"business.deletion_confirm": "Deletion confirmed",
	"business.deletion_failed": "Deletion failed",
	"business.purge": "Business permanently deleted",
	"billing.plan_create": "Plan created",
	"billing.plan_update": "Plan changed",
	"billing.plan_delete": "Plan deleted",
	"billing.subscription_assign": "Plan assigned",
	"billing.subscription_status": "Subscription status changed",
	"billing.subscription_automatic": "Subscription status changed automatically",
	"billing.charge_create": "Charge added",
	"billing.charge_cancel": "Charge cancelled",
	"billing.payment_record": "Payment recorded",
	"business.demo_extend": "Demo extended",
	"business.demo_convert": "Demo converted to production",
	"platform.demo_settings": "Changed the default demo period",
	"platform.devtools_pin": "Changed the DevTools PIN",
	"business.rebuild": "Rebuilt invoice figures",
}

const endedByLabels: Record<string, string> = {
	platform: "Ended from the console",
	business_user: "Ended in the app",
	expired: "Time ran out",
	admin_inactive: "Admin deactivated",
	admin_password_changed: "Admin changed password",
	business_unavailable: "Business suspended or closed",
	member_unavailable: "Member no longer available",
	replaced: "Replaced by a newer code",
}

export function endedByLabel(value: string): string {
	return endedByLabels[value] ?? value
}

export function SupportStatePill({ state }: { state: "pending" | "active" | "ended" }) {
	const label = state === "pending" ? "Waiting for code" : state === "active" ? "Active" : "Ended"
	return <span className={`sa-chip ${state === "active" ? "support-active" : state}`}>{label}</span>
}

export function actionLabel(action: string): string {
	return actionLabels[action] ?? action
}

const exportLabels: Record<string, string> = { pending: "Queued", running: "Preparing", completed: "Ready", failed: "Failed", expired: "Removed" }

export function ExportStatusPill({ status }: { status: string }) {
	return <span className={`sa-chip ${status}`}>{exportLabels[status] ?? status}</span>
}

const deletionLabels: Record<string, string> = {
	scheduled: "Scheduled",
	cancelled: "Cancelled",
	confirmed: "Confirmed, waiting to run",
	running: "Deleting",
	completed: "Deleted",
	failed: "Failed",
}

export function DeletionStatusPill({ status }: { status: string }) {
	return <span className={`sa-chip ${status}`}>{deletionLabels[status] ?? status}</span>
}

export function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
