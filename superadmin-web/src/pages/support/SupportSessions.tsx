import { useState } from "react"
import { Link } from "react-router-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import type { SupportSession } from "../../api/types"
import { useSession } from "../../auth/session"
import { Alert, EmptyState, ErrorState, Loading } from "../../ui/Feedback"
import { Button } from "../../ui/Form"
import { endedByLabel, formatDateTime, roleLabel, SupportStatePill } from "../../ui/Status"
import { LoginAsDialog } from "./LoginAsDialog"

/** Support sessions, newest first, with End on open ones. businessId limits them to one business. */
export function SupportSessionsTable({ businessId, openOnly = false }: { businessId?: number; openOnly?: boolean }) {
	const queryClient = useQueryClient()
	const [page, setPage] = useState(1)
	const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null)
	const query = useQuery({
		queryKey: ["support", "list", businessId ?? 0, openOnly, page],
		queryFn: () => platformApi.supportSessions({ business_id: businessId, open: openOnly, page, limit: 25 }),
		refetchInterval: 30_000,
	})
	const end = useMutation({
		mutationFn: (s: SupportSession) => platformApi.endSupportSession(s.id),
		onSuccess: () => {
			setMessage({ kind: "success", text: "Support session ended. Its token stopped working at once." })
			queryClient.invalidateQueries({ queryKey: ["support"] })
			queryClient.invalidateQueries({ queryKey: ["audit"] })
		},
		onError: (err) => setMessage({ kind: "error", text: errorMessage(err) }),
	})
	if (query.isPending) return <Loading label="Loading support sessions" />
	if (query.isError) return <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
	const { rows, total_pages } = query.data
	return (
		<>
			{message && (
				<Alert kind={message.kind} onClose={() => setMessage(null)}>
					{message.text}
				</Alert>
			)}
			{rows.length === 0 ? (
				<EmptyState title={openOnly ? "No open support sessions" : "No support sessions yet"}>Login-as sessions appear here with their reason and outcome.</EmptyState>
			) : (
				<div className="table-wrap">
					<table className="table">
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
								<th />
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
										{s.target_name}
										<div className="small muted">
											{s.target_email} · {roleLabel(s.target_role)}
										</div>
									</td>
									<td>{s.mode === "write" ? <strong>Changes allowed</strong> : "Read-only"}</td>
									<td>
										{s.reason}
										{s.write_reason && <div className="small muted">Changes: {s.write_reason}</div>}
									</td>
									<td>{formatDateTime(s.started_at)}</td>
									<td>
										{s.ended_at ? formatDateTime(s.ended_at) : s.state === "active" ? `Ends ${formatDateTime(s.expires_at)}` : "—"}
										{s.ended_by && <div className="small muted">{endedByLabel(s.ended_by)}</div>}
									</td>
									<td>
										{s.state !== "ended" && (
											<Button kind="danger" busy={end.isPending && end.variables?.id === s.id} onClick={() => end.mutate(s)}>
												End
											</Button>
										)}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
			{total_pages > 1 && (
				<div className="actions">
					<Button kind="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
						Previous
					</Button>
					<span className="small muted">
						Page {page} of {total_pages}
					</span>
					<Button kind="secondary" disabled={page >= total_pages} onClick={() => setPage((p) => p + 1)}>
						Next
					</Button>
				</div>
			)}
		</>
	)
}

/** The Support access tab of a business. Login-as is possible only while the business is active. */
export function SupportTab({ businessId, active }: { businessId: number; active: boolean }) {
	const [open, setOpen] = useState(false)
	return (
		<section className="card">
			<div className="card-head">
				<h2>Support access</h2>
				<Button onClick={() => setOpen(true)} disabled={!active}>
					Login as…
				</Button>
			</div>
			<p className="muted small">
				Login-as lets you see the app exactly as a member of this business does, to help them. It is read-only unless you allow changes with your password, lasts at most 60 minutes, and every
				request is recorded. The business's admins can see these sessions in the app.
			</p>
			{!active && <Alert kind="info">Login-as is only possible while the business is active.</Alert>}
			<SupportSessionsTable businessId={businessId} />
			{open && <LoginAsDialog businessId={businessId} onClose={() => setOpen(false)} />}
		</section>
	)
}

/** All support sessions across businesses. */
export function SupportSessionsPage() {
	const [openOnly, setOpenOnly] = useState(true)
	return (
		<>
			<section className="card">
				<label className="checkbox" style={{ marginBottom: 12 }}>
					<input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} /> Open sessions only
				</label>
				<SupportSessionsTable key={String(openOnly)} openOnly={openOnly} />
			</section>
		</>
	)
}

/**
 * Shown above every console page while this admin has an open support session or an unused code: support work can
 * never be mistaken for normal administration.
 */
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
