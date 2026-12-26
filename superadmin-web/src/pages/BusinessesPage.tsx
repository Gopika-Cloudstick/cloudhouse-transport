import { useEffect, useState } from "react"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"
import { platformApi } from "../api/platform"
import { errorMessage } from "../api/client"
import type { AccessMode, BusinessRow } from "../api/types"
import { useSession } from "../auth/session"
import { generateDemoCode, DEMO_FALLBACK_DAYS } from "../kit/common/demo"
import { BusinessMark } from "../kit/components/BusinessMark"
import { useLogoUrl } from "../ui/useLogoUrl"
import { BusinessModeTabs, DemoExpiryChip } from "../kit/components/DemoControls"
import { Select } from "../kit/components/Select"
import { TablePager } from "../kit/components/TablePager"
import { LifecycleDialog } from "./business/OverviewTab"
import { useShell } from "../layout/Shell"
import { EmptyState, ErrorState, Loading } from "../ui/Feedback"
import { formatDate, StatusPill } from "../ui/Status"
import { ConvertDemoDialog, DemoPeriodDialog, ExtendDemoDialog } from "./business/DemoDialogs"
import { DevtoolsPinDialog, RebuildDialog } from "./business/ToolbarDialogs"

const FILTERS = [
	{ value: "current", label: "Active & suspended" },
	{ value: "active", label: "Active" },
	{ value: "suspended", label: "Suspended" },
	{ value: "archived", label: "Archived" },
	{ value: "pending_deletion", label: "Pending deletion" },
	{ value: "all", label: "All statuses" },
]

/** Every business in one table, as in the POS console: Production and Demo tabs, the row opens the business, and only
 * the suspend / reactivate switch (and a demo's Extend / Convert) acts in place, each with a reason in the audit log. */
export function BusinessesPage() {
	const navigate = useNavigate()
	const { openWizard } = useShell()
	const { features } = useSession()
	const [mode, setMode] = useState<AccessMode>("production")
	const [status, setStatus] = useState("current")
	const [search, setSearch] = useState("")
	const [applied, setApplied] = useState("")
	const [page, setPage] = useState(1)
	const [pageSize, setPageSize] = useState(20)
	const [toggling, setToggling] = useState<BusinessRow | null>(null)
	const [pinOpen, setPinOpen] = useState(false)
	const [periodOpen, setPeriodOpen] = useState(false)
	const [rebuildingAll, setRebuildingAll] = useState(false)
	const [extending, setExtending] = useState<BusinessRow | null>(null)
	const [converting, setConverting] = useState<BusinessRow | null>(null)
	const demo = mode === "demo"

	// searched on the server, a moment after typing stops
	useEffect(() => {
		const timer = window.setTimeout(() => {
			setApplied(search.trim())
			setPage(1)
		}, 300)
		return () => window.clearTimeout(timer)
	}, [search])

	const query = useQuery({
		queryKey: ["businesses", mode, status, applied, page, pageSize],
		queryFn: () => platformApi.businesses({ mode, status, search: applied || undefined, page, limit: pageSize }),
		placeholderData: keepPreviousData,
	})
	const counts = query.data?.counts

	// "+ New demo" opens the same create form as a normal business, with a random code and the default demo period;
	// both can be changed in the form.
	const openNewDemo = async () => {
		let days = DEMO_FALLBACK_DAYS
		try {
			days = (await platformApi.demoSettings()).default_days
		} catch {
			// keep the fallback; the form lets the operator change it
		}
		openWizard(null, "profile", undefined, { days, code: generateDemoCode() })
	}

	const columns = demo ? 8 : 7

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
				<div style={{ width: 200 }}>
					<Select
						ariaLabel="Status"
						value={status}
						options={FILTERS}
						onChange={(next) => {
							setStatus(next)
							setPage(1)
						}}
					/>
				</div>
				<button type="button" className="sa-btn" onClick={() => setPinOpen(true)}>
					DevTools PIN
				</button>
				<button type="button" className="sa-btn" onClick={() => setPeriodOpen(true)}>
					Demo period
				</button>
				<button type="button" className="sa-btn" onClick={() => setRebuildingAll(true)}>
					Rebuild all
				</button>
				{demo ? (
					<button type="button" className="sa-btn primary" onClick={() => void openNewDemo()}>
						+ New demo
					</button>
				) : (
					<button type="button" className="sa-btn primary" onClick={() => openWizard(null)}>
						+ New business
					</button>
				)}
			</div>

			<div style={{ margin: "12px 0" }}>
				<BusinessModeTabs
					value={mode}
					onChange={(next) => {
						setMode(next)
						setPage(1)
					}}
					production={counts?.production ?? (demo ? 0 : query.data?.total ?? 0)}
					demo={counts?.demo ?? (demo ? query.data?.total ?? 0 : 0)}
				/>
			</div>

			{query.isPending ? (
				<Loading label="Loading businesses" />
			) : query.isError ? (
				<ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
			) : query.data.rows.length === 0 && !applied ? (
				<EmptyState title={demo ? "No demo businesses here" : "No businesses here"}>
					{demo ? "Use “+ New demo” to start one." : "Use “+ New business” to create one."}
				</EmptyState>
			) : (
				<>
					<div className="sa-table-wrap sa-table-wrap-fit">
						<table className="sa-table sa-table-biz">
							<thead>
								<tr>
									<th className="sa-col-biz">Business</th>
									<th className="sa-col-code">Code</th>
									<th className="sa-col-billing">Subscription</th>
									<th className="sa-col-status">Status</th>
									<th className="sa-col-langs">Seats</th>
									<th className="sa-col-renewal">{demo ? "Demo ends" : "Renewal"}</th>
									{demo && <th>Demo</th>}
									<th className="sa-col-active">Active</th>
								</tr>
							</thead>
							<tbody>
								{query.data.rows.map((b) => {
									const overdue = !!b.subscription_period_end && new Date(b.subscription_period_end) < new Date()
									return (
										<tr
											key={b.id}
											className="sa-row-link"
											title={`Open ${b.name}`}
											onClick={(event) => {
												// the row opens the business; its own buttons and switch keep doing their job
												if ((event.target as HTMLElement).closest("button, a, label, input")) return
												navigate(`/businesses/${b.id}`)
											}}
										>
											<td className="sa-col-biz">
												<div className="sa-biz">
													<RowMark business={b} />
													<span>
														<span className="sa-biz-name">{b.name}</span>
														{b.contact_name && b.contact_name !== b.name && <span className="sa-biz-sub">{b.contact_name}</span>}
													</span>
												</div>
											</td>
											<td className="sa-col-code">
												<code>{b.code}</code>
											</td>
											<td className="sa-col-billing">
												{features.billing && b.subscribed ? "Subscribed" : "Not billed"}
												{/* the subscription's price under it; without one, the business's locale */}
												<span className="sa-biz-sub">
													{features.billing && b.subscribed && b.subscription_price > 0
														? `${b.subscription_currency} ${b.subscription_price.toFixed(2)} / ${b.subscription_cycle === "yearly" ? "year" : "month"}`
														: `${b.currency} · ${b.timezone}`}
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
											<td className="sa-col-langs">{`${b.user_count} staff`}</td>
											<td className="sa-col-renewal">
												{demo ? (
													<DemoExpiryChip expiresAt={b.demo_expires_at} />
												) : features.billing && b.subscription_period_end ? (
													<span style={{ color: overdue ? "var(--sa-red)" : undefined }}>{formatDate(b.subscription_period_end)}</span>
												) : (
													"—"
												)}
												{features.billing && b.balance_due > 0 && (
													<span className="sa-chip grace" style={{ marginLeft: 6 }}>
														{b.balance_currency} {b.balance_due.toFixed(2)} due
													</span>
												)}
											</td>
											{demo && (
												<td className="sa-actions">
													<button type="button" className="sa-btn" onClick={() => setExtending(b)}>
														Extend
													</button>{" "}
													<button type="button" className="sa-btn primary" onClick={() => setConverting(b)}>
														Convert
													</button>
												</td>
											)}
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
									)
								})}
								{query.data.rows.length === 0 && (
									<tr>
										<td colSpan={columns} className="sa-empty">
											No business matches “{applied}”.
										</td>
									</tr>
								)}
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

			{/* the same dialog as the business page's Actions menu, as in the POS console */}
			{toggling && <LifecycleDialog business={toggling} action={toggling.status === "suspended" ? "reactivate" : "suspend"} onClose={() => setToggling(null)} onDone={() => undefined} />}
			{pinOpen && <DevtoolsPinDialog onClose={() => setPinOpen(false)} />}
			{periodOpen && <DemoPeriodDialog onClose={() => setPeriodOpen(false)} />}
			{extending && <ExtendDemoDialog business={extending} onClose={() => setExtending(null)} />}
			{converting && <ConvertDemoDialog business={converting} onClose={() => setConverting(null)} onConverted={() => setMode("production")} />}
			{rebuildingAll && <RebuildDialog onClose={() => setRebuildingAll(false)} />}
		</>
	)
}

/** A row's mark as in the POS list: the business's logo when it has one, otherwise its initials. */
function RowMark({ business }: { business: BusinessRow }) {
	const logoUrl = useLogoUrl(business.id, business.logo_updated_at)
	return <BusinessMark name={business.name} logoUrl={logoUrl} />
}
