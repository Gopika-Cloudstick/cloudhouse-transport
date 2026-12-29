import { useState } from "react"
import { Link } from "react-router-dom"
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import { toast } from "../../ui/toast"
import type { AppType, SupportSession } from "../../api/types"
import { useSession } from "../../auth/session"
import { Alert, EmptyState, ErrorState, Loading } from "../../ui/Feedback"
import { Button } from "../../ui/Form"
import { endedByLabel, formatDateTime, roleLabel, SupportStatePill } from "../../ui/Status"
import { LoginAsDialog } from "./LoginAsDialog"
import { TablePager } from "../../kit/components/TablePager"
import { TruncText } from "../../kit/components/TruncText"

/** Support sessions, newest first, with End on open ones, in the console kit's compact table and pager. businessId
 * limits them to one business. */
export function SupportSessionsTable({ businessId, openOnly = false }: { businessId?: number; openOnly?: boolean }) {
	const queryClient = useQueryClient()
	const [page, setPage] = useState(1)
	const [pageSize, setPageSize] = useState(20)
	const query = useQuery({
		queryKey: ["support", "list", businessId ?? 0, openOnly, page, pageSize],
		queryFn: () => platformApi.supportSessions({ business_id: businessId, open: openOnly, page, limit: pageSize }),
		refetchInterval: 30_000,
		placeholderData: keepPreviousData,
	})
	const end = useMutation({
		mutationFn: (s: SupportSession) => platformApi.endSupportSession(s.id),
		onSuccess: () => {
			toast.success("Support session ended. Its token stopped working at once.")
			queryClient.invalidateQueries({ queryKey: ["support"] })
			queryClient.invalidateQueries({ queryKey: ["audit"] })
		},
		onError: (err) => toast.error(errorMessage(err)),
	})
	if (query.isPending) return <Loading label="Loading support sessions" />
	if (query.isError) return <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
	const { rows, total } = query.data
	return (
		<>
			{rows.length === 0 ? (
				<EmptyState title={openOnly ? "No open support sessions" : "No support sessions yet"}>Login-as sessions appear here with who was signed in as whom, and how each ended.</EmptyState>
			) : (
				<div className="sa-panel-table">
					<table className="sa-table sa-table-compact">
						<thead>
							<tr>
								<th>State</th>
								{!businessId && <th>Business</th>}
								<th>Platform admin</th>
								<th>Acting as</th>
								<th>Access</th>
								<th>Reason</th>
								<th>Started</th>
								<th>Ended</th>
								<th aria-label="Actions" />
							</tr>
						</thead>
						<tbody>
							{rows.map((s) => (
								<tr key={s.id}>
									<td>
										<SupportStatePill state={s.state} />
									</td>
									{!businessId && <td>{s.business_id ? <Link to={`/businesses/${s.business_id}?tab=support`}>{s.business_name}</Link> : s.business_name}</td>}
									<td>{s.admin_email}</td>
									<td>
										<span className="sa-biz-name">{s.target_name}</span>
										<div className="sa-biz-sub">
											{s.target_email} · {roleLabel(s.target_role)}
										</div>
									</td>
									<td>{s.mode === "write" ? <span className="sa-chip suspended">Changes allowed</span> : <span className="sa-chip">Read-only</span>}</td>
									<td>
										<TruncText text={s.reason || "—"} />
										{s.write_reason && <div className="sa-biz-sub">Changes: {s.write_reason}</div>}
									</td>
									<td>{formatDateTime(s.started_at)}</td>
									<td>
										{s.ended_at ? formatDateTime(s.ended_at) : s.state === "active" ? `Ends ${formatDateTime(s.expires_at)}` : "—"}
										{s.ended_by && <div className="sa-biz-sub">{endedByLabel(s.ended_by)}</div>}
									</td>
									<td className="sa-actions">
										{s.state !== "ended" && (
											<button type="button" className="sa-btn danger" disabled={end.isPending && end.variables?.id === s.id} onClick={() => end.mutate(s)}>
												{end.isPending && end.variables?.id === s.id ? "Ending…" : "End"}
											</button>
										)}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
			<TablePager
				page={page}
				pageSize={pageSize}
				total={total}
				onPage={setPage}
				onPageSize={(size) => {
					setPageSize(size)
					setPage(1)
				}}
			/>
		</>
	)
}

/** The Support access tab of a business. Login-as is possible only while the business is active. */
export function SupportTab({ businessId, active, appType = "mobile" }: { businessId: number; active: boolean; appType?: AppType }) {
	const [open, setOpen] = useState(false)
	return (
		<div className="sa-panel">
			<div className="sa-panel-head">
				<h3>Support access</h3>
				<button type="button" className="sa-btn primary" onClick={() => setOpen(true)} disabled={!active} title={active ? undefined : "Only an active business can be supported"}>
					Login as…
				</button>
			</div>
			<p className="sa-hint">
				Login-as lets you see the app exactly as a member of this business does, to help them. It is read-only unless you allow changes with your password, lasts at most 60 minutes, and every
				request is recorded. The business's staff can see these sessions in the app.
			</p>
			{!active && <Alert kind="info">Login-as is only possible while the business is active.</Alert>}
			<SupportSessionsTable businessId={businessId} />
			{open && <LoginAsDialog businessId={businessId} appType={appType} onClose={() => setOpen(false)} />}
		</div>
	)
}

export function SupportBanner() {
	const { admin } = useSession()
	const queryClient = useQueryClient()
	const query = useQuery({
		queryKey: ["support", "mine"],
		queryFn: () => platformApi.supportSessions({ mine: true, open: true, limit: 10 }),
		refetchInterval: 15_000,
		enabled: Boolean(admin),
	})
	const end = useMutation({
		mutationFn: (id: number) => platformApi.endSupportSession(id),
		onSettled: () => queryClient.invalidateQueries({ queryKey: ["support"] }),
	})
	const open = (query.data?.rows ?? []).filter((s) => s.state !== "ended")
	if (open.length === 0) return null
	return (
		<>
			{open.map((s) => (
				<div className="support-banner" role="alert" key={s.id}>
					<span>
						{s.state === "active" ? "SUPPORT SESSION ACTIVE" : "LOGIN-AS CODE WAITING"} · {admin?.email} acting as {s.target_name} ({s.target_email}) in {s.business_name} ·{" "}
						{s.mode === "write" ? "changes allowed" : "read-only"}
						{s.state === "active" ? ` · ends ${formatDateTime(s.expires_at)}` : ""}
					</span>
					<Button busy={end.isPending && end.variables === s.id} onClick={() => end.mutate(s.id)}>
						End now
					</Button>
				</div>
			))}
		</>
	)
}
