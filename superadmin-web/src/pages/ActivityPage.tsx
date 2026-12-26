import { useEffect, useState } from "react"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { platformApi } from "../api/platform"
import { errorMessage } from "../api/client"
import type { AuditRow } from "../api/types"
import { ActivityTable as KitActivityTable, type ActivityRow } from "../kit/components/ActivityTable"
import { Select } from "../kit/components/Select"
import { ErrorState, Loading } from "../ui/Feedback"
import { actionLabel } from "../ui/Status"

/** A page of the log, as POS's (AUDIT_PAGE_SIZE): searched and paged on the server because the log grows without limit. */
export const AUDIT_PAGE_SIZE = 50
/** The most recent actions of one business, which its Activity log tab lists (the server's largest page). */
const BUSINESS_ACTIVITY_LIMIT = 100

/** The action filter lists every action actually recorded, as the POS console's does (GET /audit-log/actions). */
function useActionOptions() {
	const actions = useQuery({ queryKey: ["audit", "actions"], queryFn: platformApi.auditActions, staleTime: 60_000 })
	return [{ value: "", label: "All actions" }, ...(actions.data ?? []).map((value) => ({ value, label: actionLabel(value) }))]
}

const toRow = (row: AuditRow): ActivityRow => ({
	id: row.id,
	createdAt: row.created_at,
	actor: row.admin_email || "—",
	action: actionLabel(row.action),
	business: row.business_name,
	detail: detailSummary(row.detail) || "—",
	reason: row.reason,
})

/** Every console action, who took it and why: POS's Audit Log page (pages/AuditLogPage.tsx). Search and the action
 * filter, the kit's activity table with one server page, and Previous / Next when there is more than one page. */
export function ActivityPage() {
	const [search, setSearch] = useState("")
	const [applied, setApplied] = useState("")
	const [action, setAction] = useState("")
	const [page, setPage] = useState(1)
	const actionOptions = useActionOptions()

	// searched on the server, a moment after typing stops
	useEffect(() => {
		const timer = window.setTimeout(() => setApplied(search.trim()), 300)
		return () => window.clearTimeout(timer)
	}, [search])
	useEffect(() => setPage(1), [action, applied])

	const query = useQuery({
		queryKey: ["audit", undefined, action, applied, page, AUDIT_PAGE_SIZE],
		queryFn: () => platformApi.audit({ action: action || undefined, search: applied || undefined, page, limit: AUDIT_PAGE_SIZE }),
		placeholderData: keepPreviousData,
	})
	const totalPages = Math.max(query.data ? Math.ceil(query.data.total / AUDIT_PAGE_SIZE) : 1, 1)

	return (
		<div className="sa-table-wrap">
			<div className="sa-toolbar">
				<input
					className="sa-search"
					placeholder="Search audit log…"
					title="Searches: business, admin, reason"
					aria-label="Search audit log"
					value={search}
					onChange={(event) => setSearch(event.target.value)}
				/>
				<div style={{ width: 220 }}>
					<Select ariaLabel="Action" value={action} options={actionOptions} onChange={setAction} />
				</div>
			</div>
			{query.isError && <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />}
			{query.isPending ? (
				<Loading label="Loading activity" />
			) : (
				query.data && <KitActivityTable showBusiness rows={query.data.rows.map(toRow)} emptyText={applied || action ? "No actions match." : "No actions logged yet."} />
			)}
			{totalPages > 1 && (
				<div className="sa-toolbar" style={{ justifyContent: "flex-end", marginTop: 10 }}>
					<span className="sa-hint">
						Page {page} of {totalPages}
					</span>
					<button type="button" className="sa-btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>
						Previous
					</button>
					<button type="button" className="sa-btn" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
						Next
					</button>
				</div>
			)}
		</div>
	)
}

/** A business's Activity log tab, as in POS: the kit's activity table of that business's recent actions, nothing else. */
export function BusinessActivity({ businessId }: { businessId: number }) {
	const query = useQuery({
		queryKey: ["audit", businessId, "", "", 1, BUSINESS_ACTIVITY_LIMIT],
		queryFn: () => platformApi.audit({ business_id: businessId, page: 1, limit: BUSINESS_ACTIVITY_LIMIT }),
	})
	if (query.isPending) return <Loading label="Loading activity" />
	if (query.isError) return <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
	return <KitActivityTable rows={query.data.rows.map(toRow)} emptyText="No actions logged for this business yet." />
}

/** A short line about what changed: the user or fields involved. */
export function detailSummary(detail: Record<string, unknown> | null | undefined): string {
	const after = (detail?.after ?? {}) as Record<string, unknown>
	const before = (detail?.before ?? {}) as Record<string, unknown>
	const parts: string[] = []
	if (typeof after.email === "string") parts.push(after.email)
	const changed = Object.keys(after).filter((k) => k !== "email" && k !== "user_id" && typeof after[k] !== "object" && before[k] !== undefined && before[k] !== after[k])
	if (changed.length) parts.push(changed.map((k) => `${k}: ${String(before[k])} → ${String(after[k])}`).join(", "))
	return parts.join(" · ")
}
