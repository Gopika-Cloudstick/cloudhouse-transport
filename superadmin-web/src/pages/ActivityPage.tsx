import { useState } from "react"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { Link } from "react-router-dom"
import { platformApi } from "../api/platform"
import { errorMessage } from "../api/client"
import { EmptyState, ErrorState, Loading } from "../ui/Feedback"
import { Button, SelectField, TextField } from "../ui/Form"
import { actionLabel, formatDateTime } from "../ui/Status"

const actionOptions = [
	{ value: "", label: "All actions" },
	{ value: "business", label: "Business changes" },
	{ value: "user", label: "User changes" },
	{ value: "platform", label: "Console sign-ins and passwords" },
]

export function ActivityPage() {
	return (
		<>
			<section className="card">
				<ActivityTable />
			</section>
		</>
	)
}

export function ActivityTable({ businessId }: { businessId?: number }) {
	const [action, setAction] = useState("")
	const [search, setSearch] = useState("")
	const [applied, setApplied] = useState("")
	const [page, setPage] = useState(1)
	const query = useQuery({
		queryKey: ["audit", businessId, action, applied, page],
		queryFn: () => platformApi.audit({ business_id: businessId, action: action || undefined, search: applied || undefined, page, limit: 50 }),
		placeholderData: keepPreviousData,
	})
	return (
		<>
			<form
				className="toolbar"
				onSubmit={(e) => {
					e.preventDefault()
					setApplied(search.trim())
					setPage(1)
				}}
			>
				<SelectField
					label="Action"
					value={action}
					options={actionOptions}
					onChange={(e) => {
						setAction(e.target.value)
						setPage(1)
					}}
				/>
				{!businessId && <TextField label="Search" placeholder="Business, admin or reason" value={search} onChange={(e) => setSearch(e.target.value)} />}
				{!businessId && (
					<Button type="submit" kind="secondary">
						Search
					</Button>
				)}
			</form>
			{query.isPending ? (
				<Loading label="Loading activity" />
			) : query.isError ? (
				<ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
			) : query.data.rows.length === 0 ? (
				<EmptyState title="No activity to show" />
			) : (
				<>
					<div className="table-wrap">
						<table>
							<thead>
								<tr>
									<th>When</th>
									<th>What</th>
									{!businessId && <th>Business</th>}
									<th>Who</th>
									<th>Reason</th>
								</tr>
							</thead>
							<tbody>
								{query.data.rows.map((row) => (
									<tr key={row.id}>
										<td className="small muted">{formatDateTime(row.created_at)}</td>
										<td>
											{actionLabel(row.action)}
											<Summary detail={row.detail} />
										</td>
										{!businessId && <td>{row.business_id ? <Link to={`/businesses/${row.business_id}`}>{row.business_name}</Link> : row.business_name || "—"}</td>}
										<td className="small">
											{row.admin_email || "—"}
											<div className="muted">{row.ip}</div>
										</td>
										<td>{row.reason || "—"}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
					<div className="pager">
						<span>
							{query.data.total} entr{query.data.total === 1 ? "y" : "ies"} · page {query.data.page} of {Math.max(1, query.data.total_pages)}
						</span>
						<div className="actions">
							<Button kind="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
								Previous
							</Button>
							<Button kind="secondary" disabled={page >= query.data.total_pages} onClick={() => setPage(page + 1)}>
								Next
							</Button>
						</div>
					</div>
				</>
			)}
		</>
	)
}

/** A short line about what changed: the user or fields involved. */
function Summary({ detail }: { detail: Record<string, unknown> }) {
	const after = (detail?.after ?? {}) as Record<string, unknown>
	const before = (detail?.before ?? {}) as Record<string, unknown>
	const parts: string[] = []
	if (typeof after.email === "string") parts.push(after.email)
	const changed = Object.keys(after).filter((k) => k !== "email" && k !== "user_id" && typeof after[k] !== "object" && before[k] !== undefined && before[k] !== after[k])
	if (changed.length) parts.push(changed.map((k) => `${k}: ${String(before[k])} → ${String(after[k])}`).join(", "))
	if (!parts.length) return null
	return <div className="muted small">{parts.join(" · ")}</div>
}
