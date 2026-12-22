import { useQuery } from "@tanstack/react-query"
import { Link, useNavigate } from "react-router-dom"
import { platformApi } from "../api/platform"
import { errorMessage } from "../api/client"
import { EmptyState, ErrorState, Loading } from "../ui/Feedback"
import { StatusPill, actionLabel, formatDate, formatDateTime } from "../ui/Status"
import { Stat } from "../kit/components/Stat"

export function DashboardPage() {
	const navigate = useNavigate()
	const query = useQuery({ queryKey: ["dashboard"], queryFn: platformApi.dashboard })
	if (query.isPending) return <Loading label="Loading the dashboard" />
	if (query.isError) return <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
	const d = query.data
	return (
		<>
			<section className="sa-cards sa-detail-stats">
				<Stat label="New businesses" value={d.totals.new_businesses_30d} sub="in the last 30 days" />
				<Stat label="Archived" value={d.businesses.by_status.archived} sub="hidden from the default list" />
				<Stat label="Users" value={d.totals.active_users} sub={`${d.totals.signed_in_30d} signed in within 30 days`} />
				<Stat label="Invoices" value={d.totals.invoices} sub={`${d.totals.invoices_30d} in 30 days`} />
			</section>
			<div className="sa-detail-grid">
				<section className="sa-panel">
					<div className="card-head">
						<h3>Newest businesses</h3>
						<Link to="/">All businesses</Link>
					</div>
					{d.recent_businesses.length === 0 ? (
						<EmptyState title="No businesses yet">Create the first one with New business.</EmptyState>
					) : (
						<table>
							<tbody>
								{d.recent_businesses.map((b) => (
									<tr key={b.id} className="clickable" onClick={() => navigate(`/businesses/${b.id}`)}>
										<td>
											<Link to={`/businesses/${b.id}`}>{b.name}</Link>
											<div className="muted small">{b.code}</div>
										</td>
										<td>
											<StatusPill status={b.status} />
										</td>
										<td className="muted small">{formatDate(b.created_at)}</td>
									</tr>
								))}
							</tbody>
						</table>
					)}
				</section>
				<section className="sa-panel">
					<div className="card-head">
						<h3>Recent activity</h3>
						<Link to="/activity">Activity log</Link>
					</div>
					{d.recent_activity.length === 0 ? (
						<EmptyState title="No activity yet" />
					) : (
						<table>
							<tbody>
								{d.recent_activity.map((row) => (
									<tr key={row.id}>
										<td>
											{actionLabel(row.action)}
											{row.business_name && <div className="muted small">{row.business_name}</div>}
										</td>
										<td className="muted small">
											{row.admin_email}
											<div>{formatDateTime(row.created_at)}</div>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					)}
				</section>
			</div>
			{d.suspended_businesses.length > 0 && (
				<section className="sa-panel" style={{ marginTop: 16 }}>
					<h3>Suspended businesses</h3>
					<table>
						<thead>
							<tr>
								<th>Business</th>
								<th>Reason</th>
								<th>Since</th>
							</tr>
						</thead>
						<tbody>
							{d.suspended_businesses.map((b) => (
								<tr key={b.id} className="clickable" onClick={() => navigate(`/businesses/${b.id}`)}>
									<td>
										<Link to={`/businesses/${b.id}`}>{b.name}</Link>
									</td>
									<td>{b.status_reason || "—"}</td>
									<td className="muted small">{formatDateTime(b.status_changed_at)}</td>
								</tr>
							))}
						</tbody>
					</table>
				</section>
			)}
		</>
	)
}

