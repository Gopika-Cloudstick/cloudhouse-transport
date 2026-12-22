import { useEffect, useState } from "react"
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"
import { platformApi } from "../api/platform"
import { errorMessage } from "../api/client"
import type { BusinessRow } from "../api/types"
import { BusinessMark } from "../kit/components/BusinessMark"
import { Seg } from "../kit/components/Seg"
import { TablePager } from "../kit/components/TablePager"
import { ConfirmWithReason } from "../ui/Dialogs"
import { EmptyState, ErrorState, Loading } from "../ui/Feedback"
import { formatDate, formatDateTime, StatusPill } from "../ui/Status"

const FILTERS: [string, string][] = [
	["current", "Active & suspended"],
	["active", "Active"],
	["suspended", "Suspended"],
	["archived", "Archived"],
	["pending_deletion", "Pending deletion"],
	["all", "All"],
]

/** Every business in one table, as in the other CloudHouse consoles: the row opens the business, and only the
 * suspend / reactivate switch acts in place (with a reason, recorded in the audit log). */
export function BusinessesPage() {
	const navigate = useNavigate()
	const queryClient = useQueryClient()
	const [status, setStatus] = useState("current")
	const [search, setSearch] = useState("")
	const [applied, setApplied] = useState("")
	const [page, setPage] = useState(1)
	const [pageSize, setPageSize] = useState(20)
	const [toggling, setToggling] = useState<BusinessRow | null>(null)

	// searched on the server, a moment after typing stops
	useEffect(() => {
		const timer = window.setTimeout(() => {
			setApplied(search.trim())
			setPage(1)
		}, 300)
		return () => window.clearTimeout(timer)
	}, [search])

	const query = useQuery({
		queryKey: ["businesses", status, applied, page, pageSize],
		queryFn: () => platformApi.businesses({ status, search: applied || undefined, page, limit: pageSize }),
		placeholderData: keepPreviousData,
	})

	const lifecycle = async (business: BusinessRow, action: "suspend" | "reactivate", reason: string) => {
		try {
			await platformApi.lifecycle(business.id, action, reason)
		} catch (err) {
			throw new Error(errorMessage(err))
		}
		queryClient.invalidateQueries({ queryKey: ["businesses"] })
		queryClient.invalidateQueries({ queryKey: ["business", business.id] })
		queryClient.invalidateQueries({ queryKey: ["dashboard"] })
		queryClient.invalidateQueries({ queryKey: ["audit"] })
	}

	return (
		<>
			<div className="sa-toolbar">
				<input
					className="sa-search"
					placeholder="Search businesses…"
					title="Searches: name, code, contact"
					aria-label="Search businesses"
					value={search}
					onChange={(event) => setSearch(event.target.value)}
				/>
				<button type="button" className="sa-btn primary" onClick={() => navigate("/businesses/new")}>
					+ New business
				</button>
			</div>

			<div className="sa-filter">
				<Seg
					value={status}
					options={FILTERS}
					onChange={(next) => {
						setStatus(next)
						setPage(1)
					}}
				/>
			</div>

			{query.isPending ? (
				<Loading label="Loading businesses" />
			) : query.isError ? (
				<ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
			) : query.data.rows.length === 0 ? (
				<EmptyState title={applied ? `No business matches “${applied}”` : "No businesses here"}>{applied ? "Try another name or code." : "Use “+ New business” to create one."}</EmptyState>
			) : (
				<>
					<div className="sa-table-wrap sa-table-wrap-fit">
						<table className="sa-table sa-table-biz">
							<thead>
								<tr>
									<th className="sa-col-biz">Business</th>
									<th className="sa-col-code">Code</th>
									<th className="sa-col-url">Currency · time zone</th>
									<th className="sa-col-plan">Usage</th>
									<th className="sa-col-status">Status</th>
									<th className="sa-col-langs">Last sign-in</th>
									<th className="sa-col-renewal">Created</th>
									<th className="sa-col-active">Active</th>
								</tr>
							</thead>
							<tbody>
								{query.data.rows.map((b) => (
									<tr
										key={b.id}
										className="sa-row-link"
										title={`Open ${b.name}`}
										onClick={(event) => {
											// the row opens the business; its own switch keeps doing its job
											if ((event.target as HTMLElement).closest("button, a, label, input")) return
											navigate(`/businesses/${b.id}`)
										}}
									>
										<td className="sa-col-biz">
											<div className="sa-biz">
												<BusinessMark name={b.name} />
												<span>
													<span className="sa-biz-name">{b.name}</span>
													{b.contact_name && b.contact_name !== b.name && <span className="sa-biz-sub">{b.contact_name}</span>}
												</span>
											</div>
										</td>
										<td className="sa-col-code">
											<code>{b.code}</code>
										</td>
										<td className="sa-col-url">
											{b.currency}
											<span className="sa-biz-sub">{b.timezone}</span>
										</td>
										<td className="sa-col-plan">
											{b.user_count} user{b.user_count === 1 ? "" : "s"}
											<span className="sa-biz-sub">
												{b.invoice_count} invoice{b.invoice_count === 1 ? "" : "s"}
											</span>
										</td>
										<td className="sa-col-status">
											<StatusPill status={b.status} />
											{b.deletion_requested_at && (
												<span className="sa-chip scheduled" style={{ marginLeft: 6 }}>
													Deletion scheduled
												</span>
											)}
										</td>
										<td className="sa-col-langs">{formatDateTime(b.last_login_at)}</td>
										<td className="sa-col-renewal">{formatDate(b.created_at)}</td>
										<td className="sa-col-active">
											<label
												className="sa-toggle"
												title={b.status === "archived" ? "Archived: restore it on its page" : b.status === "suspended" ? "Reactivate business" : "Suspend business"}
											>
												<input
													type="checkbox"
													aria-label={b.status === "suspended" ? `Reactivate ${b.name}` : `Suspend ${b.name}`}
													checked={b.status === "active"}
													disabled={b.status === "archived"}
													onChange={() => setToggling(b)}
												/>
												<span className="sa-toggle-track">
													<span className="sa-toggle-thumb" />
												</span>
											</label>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
					<TablePager
						page={page}
						pageSize={pageSize}
						total={query.data.total}
						onPage={setPage}
						onPageSize={(size) => {
							setPageSize(size)
							setPage(1)
						}}
					/>
				</>
			)}

			{toggling &&
				(toggling.status === "suspended" ? (
					<ConfirmWithReason
						title={`Reactivate ${toggling.name}`}
						message="Its users can sign in again."
						confirmLabel="Reactivate"
						onConfirm={(reason) => lifecycle(toggling, "reactivate", reason)}
						onClose={() => setToggling(null)}
					/>
				) : (
					<ConfirmWithReason
						title={`Suspend ${toggling.name}`}
						message="Its users are signed out at once and cannot sign in until the business is reactivated. No data is changed."
						confirmLabel="Suspend"
						danger
						onConfirm={(reason) => lifecycle(toggling, "suspend", reason)}
						onClose={() => setToggling(null)}
					/>
				))}
		</>
	)
}
