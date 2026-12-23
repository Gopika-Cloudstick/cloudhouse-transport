import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import { toast } from "../../ui/toast"
import type { Business, BusinessDeletion, BusinessExport, DeletionInput } from "../../api/types"
import { Alert, EmptyState, ErrorState, Loading } from "../../ui/Feedback"
import { TextField } from "../../ui/Form"
import { ConfirmWithReason, Modal, ReasonBox } from "../../ui/Dialogs"
import { DeletionStatusPill, ExportStatusPill, formatBytes, formatDateTime } from "../../ui/Status"

const WORKING = new Set(["pending", "running", "confirmed"])
const OPEN = new Set(["scheduled", "confirmed", "running", "failed"])

/** Whether a deletion can be confirmed: scheduled (or failed) and past its waiting period. */
export function confirmable(deletion: BusinessDeletion, now = Date.now()): boolean {
	return (deletion.status === "scheduled" || deletion.status === "failed") && new Date(deletion.purge_after).getTime() <= now
}

/** Problems with the step-up form; empty when it can be sent. */
export function deletionProblems(input: DeletionInput, code: string, needReason: boolean): Partial<Record<keyof DeletionInput, string>> {
	const problems: Partial<Record<keyof DeletionInput, string>> = {}
	if (needReason && (input.reason ?? "").trim().length < 5) problems.reason = "Please give a reason (at least 5 characters)"
	if (input.confirm_code.trim().toLowerCase() !== code.toLowerCase()) problems.confirm_code = `Type ${code} to confirm`
	if (input.password === "") problems.password = "Enter your password"
	return problems
}

async function saveDownload(exportId: number) {
	const { blob, fileName } = await platformApi.downloadExport(exportId)
	const url = URL.createObjectURL(blob)
	const link = document.createElement("a")
	link.href = url
	link.download = fileName
	document.body.appendChild(link)
	link.click()
	link.remove()
	setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Export of the business's data, and its permanent deletion. Deletion needs an archived business and an export.
 * onDeleted runs once the final deletion is confirmed: as in POS, the console then leaves the business's page, which is
 * about to stop existing (the worker deletes it within moments). */
export function DangerTab({ business, onDeleted }: { business: Business; onDeleted?: () => void }) {
	const queryClient = useQueryClient()
	const [dialog, setDialog] = useState<"export" | "request" | "cancel" | "confirm" | null>(null)
	const exports = useQuery({
		queryKey: ["exports", business.id],
		queryFn: () => platformApi.exports(business.id),
		refetchInterval: (query) => ((query.state.data ?? []).some((row) => WORKING.has(row.status)) ? 4000 : false),
	})
	const deletions = useQuery({
		queryKey: ["deletions", business.id],
		queryFn: () => platformApi.deletions(business.id),
		refetchInterval: (query) => ((query.state.data ?? []).some((row) => row.status === "confirmed" || row.status === "running") ? 5000 : false),
	})
	const refresh = () => {
		queryClient.invalidateQueries({ queryKey: ["exports", business.id] })
		queryClient.invalidateQueries({ queryKey: ["deletions", business.id] })
		queryClient.invalidateQueries({ queryKey: ["business", business.id] })
		queryClient.invalidateQueries({ queryKey: ["businesses"] })
		queryClient.invalidateQueries({ queryKey: ["audit"] })
	}
	const download = useMutation({
		mutationFn: (id: number) => saveDownload(id),
		onSuccess: () => refresh(),
		onError: (error) => toast.error(errorMessage(error)),
	})
	const fail = (error: unknown): never => {
		throw new Error(errorMessage(error))
	}
	const open = (deletions.data ?? []).find((row) => OPEN.has(row.status))
	const hasExport = (exports.data ?? []).some((row) => row.status === "completed")
	const exportBusy = (exports.data ?? []).some((row) => row.status === "pending" || row.status === "running")

	return (
		<>
			<div className="sa-panel">
				<div className="sa-panel-head">
					<h3>Export data</h3>
					<button type="button" className="sa-btn primary" onClick={() => setDialog("export")} disabled={exportBusy}>
						{exportBusy ? "Export in progress…" : "Export all data"}
					</button>
				</div>
				<p className="sa-hint">
					A ZIP archive with every record of this business (JSON and CSV, with ids kept so records still link up), its attachments and logo, and
					its activity. Passwords and support codes are never included. Archives are kept for 7 days, can only be downloaded here, and every
					download is recorded.
				</p>
				{exports.isPending ? (
					<Loading label="Loading exports" />
				) : exports.isError ? (
					<ErrorState message={errorMessage(exports.error)} onRetry={() => exports.refetch()} />
				) : exports.data.length === 0 ? (
					<EmptyState title="No exports yet" />
				) : (
					<ExportsTable rows={exports.data} downloading={download.isPending ? download.variables : undefined} onDownload={(id) => download.mutate(id)} />
				)}
			</div>

			<div className="sa-panel danger-zone">
				<h3>Permanent deletion</h3>
				{deletions.isPending ? (
					<Loading label="Loading" />
				) : deletions.isError ? (
					<ErrorState message={errorMessage(deletions.error)} onRetry={() => deletions.refetch()} />
				) : open ? (
					<OpenDeletion
						deletion={open}
						onCancel={() => setDialog("cancel")}
						onConfirm={() => setDialog("confirm")}
					/>
				) : (
					<>
						<ol className="steps">
							<li>Archive the business (Actions menu on its page). Archiving deletes nothing and can be undone.</li>
							<li>Export its data and keep the archive safe.</li>
							<li>Schedule the deletion. It waits 30 days and can be cancelled at any time until it runs.</li>
							<li>After 30 days, confirm with your password and a fresh export (made and downloaded in the last 24 hours).</li>
							<li>The data, the staff logins of this business and its export files are then deleted for good. The activity log is kept.</li>
						</ol>
						{business.status !== "archived" ? (
							<Alert kind="info">Only an archived business can be deleted. This business is {business.status}.</Alert>
						) : !hasExport ? (
							<Alert kind="info">Export the business's data first.</Alert>
						) : null}
						<div className="sa-panel-actions">
							<button type="button" className="sa-btn danger" disabled={business.status !== "archived" || !hasExport} onClick={() => setDialog("request")}>
								Schedule permanent deletion
							</button>
						</div>
					</>
				)}
				{(deletions.data ?? []).length > 0 && <DeletionHistory rows={deletions.data ?? []} />}
			</div>

			{dialog === "export" && (
				<ConfirmWithReason
					title="Export all data"
					message={
						<>
							An archive of everything <strong>{business.name}</strong> has stored is prepared in the background. It contains customer and staff
							details, so store it securely.
						</>
					}
					confirmLabel="Start export"
					onClose={() => setDialog(null)}
					onConfirm={async (reason) => {
						await platformApi.requestExport(business.id, reason).catch(fail)
						toast.success("The export is being prepared. It appears below when it is ready.")
						refresh()
					}}
				/>
			)}
			{dialog === "cancel" && (
				<ConfirmWithReason
					title="Cancel deletion"
					message="The business stays archived with all its data. It can be restored afterwards."
					confirmLabel="Cancel deletion"
					onClose={() => setDialog(null)}
					onConfirm={async (reason) => {
						await platformApi.cancelDeletion(business.id, reason).catch(fail)
						toast.success("Deletion cancelled. Nothing was deleted.")
						refresh()
					}}
				/>
			)}
			{(dialog === "request" || dialog === "confirm") && (
				<DeletionDialog
					business={business}
					mode={dialog}
					onClose={() => setDialog(null)}
					onSubmit={async (input) => {
						if (dialog === "request") {
							await platformApi.requestDeletion(business.id, input).catch(fail)
							toast.success("Deletion scheduled. It can be cancelled until it runs.")
						} else {
							await platformApi.confirmDeletion(business.id, input).catch(fail)
							toast.success("Deletion confirmed. The business will be deleted in the next few minutes.")
							if (onDeleted) {
								// leave the page, and refresh only what outlives the business: reloading the business itself
								// would ask for one the worker is removing (a 404)
								onDeleted()
								queryClient.invalidateQueries({ queryKey: ["businesses"] })
								queryClient.invalidateQueries({ queryKey: ["audit"] })
								return
							}
						}
						refresh()
					}}
				/>
			)}
		</>
	)
}

function ExportsTable({ rows, downloading, onDownload }: { rows: BusinessExport[]; downloading?: number; onDownload: (id: number) => void }) {
	return (
		<div className="sa-panel-table">
			<table className="sa-table sa-table-compact">
				<thead>
					<tr>
						<th>Requested</th>
						<th>Status</th>
						<th>Size</th>
						<th>Available until</th>
						<th>Downloaded</th>
						<th aria-label="Actions" />
					</tr>
				</thead>
				<tbody>
					{rows.map((row) => (
						<tr key={row.id}>
							{/* who asked sits under the date: a separate column pushed the Download button out of the dialog */}
							<td>
								{formatDateTime(row.created_at)}
								<div className="sa-biz-sub">by {row.requested_by_email}</div>
								<div className="sa-biz-sub">{row.reason}</div>
							</td>
							<td>
								<ExportStatusPill status={row.status} />
								{row.status === "failed" && row.error && <div className="sa-biz-sub">{row.error}</div>}
							</td>
							<td>{row.status === "completed" ? formatBytes(row.size_bytes) : "—"}</td>
							<td>{row.status === "completed" ? formatDateTime(row.expires_at) : "—"}</td>
							<td>{row.download_count > 0 ? `${row.download_count}× · ${formatDateTime(row.downloaded_at)}` : "Not yet"}</td>
							<td className="sa-actions">
								{row.status === "completed" && (
									<button type="button" className="sa-btn" disabled={downloading === row.id} aria-busy={downloading === row.id} onClick={() => onDownload(row.id)}>
										Download
									</button>
								)}
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	)
}

function OpenDeletion({ deletion, onCancel, onConfirm }: { deletion: BusinessDeletion; onCancel: () => void; onConfirm: () => void }) {
	const due = confirmable(deletion)
	return (
		<>
			{deletion.status === "scheduled" && (
				<Alert kind="warning">
					Scheduled for deletion. It can be confirmed from <strong>{formatDateTime(deletion.purge_after)}</strong>
					{due ? " (now)" : ""}. Until then nothing is deleted.
				</Alert>
			)}
			{(deletion.status === "confirmed" || deletion.status === "running") && (
				<Alert kind="warning">Confirmed by {deletion.confirmed_by_email}. The business is being deleted in the background.</Alert>
			)}
			{deletion.status === "failed" && (
				<Alert kind="error">
					The deletion did not complete: {deletion.last_error || "unknown error"}. Nothing was deleted. Try again or cancel it.
				</Alert>
			)}
			<dl className="sa-kv">
				<dt>Status</dt>
				<dd>
					<DeletionStatusPill status={deletion.status} />
				</dd>
				<dt>Requested</dt>
				<dd>
					{formatDateTime(deletion.requested_at)} by {deletion.requested_by_email}
				</dd>
				<dt>Reason</dt>
				<dd>{deletion.reason}</dd>
				<dt>Waiting period ends</dt>
				<dd>{formatDateTime(deletion.purge_after)}</dd>
			</dl>
			<div className="sa-panel-actions">
				{deletion.status !== "running" && (
					<button type="button" className="sa-btn" onClick={onCancel}>
						Cancel deletion
					</button>
				)}
				{(deletion.status === "scheduled" || deletion.status === "failed") && (
					<button type="button" className="sa-btn danger" disabled={!due} onClick={onConfirm}>
						{deletion.status === "failed" ? "Try again" : "Confirm permanent deletion"}
					</button>
				)}
			</div>
		</>
	)
}

function DeletionHistory({ rows }: { rows: BusinessDeletion[] }) {
	return (
		<>
			<h3 style={{ marginTop: 20 }}>History</h3>
			<div className="sa-panel-table">
				<table className="sa-table sa-table-compact">
					<thead>
						<tr>
							<th>Requested</th>
							<th>Status</th>
							<th>Details</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => (
							<tr key={row.id}>
								<td>
									{formatDateTime(row.requested_at)}
									<div className="sa-biz-sub">{row.requested_by_email}</div>
								</td>
								<td>
									<DeletionStatusPill status={row.status} />
								</td>
								<td>
									{row.status === "cancelled"
										? `Cancelled ${formatDateTime(row.cancelled_at)} by ${row.cancelled_by_email}: ${row.cancel_reason}`
										: row.reason}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</>
	)
}

/** The step-up confirmation: the business code typed out and the admin's own password (plus a reason to schedule). */
export function DeletionDialog({
	business,
	mode,
	onSubmit,
	onClose,
}: {
	business: Business
	mode: "request" | "confirm"
	onSubmit: (input: DeletionInput) => Promise<unknown>
	onClose: () => void
}) {
	const [input, setInput] = useState<DeletionInput>({ reason: "", password: "", confirm_code: "" })
	const [touched, setTouched] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState("")
	const problems = deletionProblems(input, business.code, mode === "request")
	const submit = async () => {
		setTouched(true)
		if (Object.keys(problems).length > 0) return
		setBusy(true)
		setError("")
		try {
			await onSubmit(mode === "request" ? input : { password: input.password, confirm_code: input.confirm_code })
			onClose()
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err))
			setInput((current) => ({ ...current, password: "" }))
			setBusy(false)
		}
	}
	return (
		<Modal
			title={`${mode === "request" ? "Schedule permanent deletion" : "Confirm permanent deletion"} — ${business.name}`}
			onClose={busy ? () => {} : onClose}
			foot={
				<>
					<span className="sa-foot-spacer" />
					<button type="button" className="sa-btn" onClick={onClose} disabled={busy}>
						Back
					</button>
					<button type="button" className="sa-btn danger" onClick={submit} disabled={busy} aria-busy={busy}>
						{busy ? "Working…" : mode === "request" ? "Schedule deletion" : "Delete permanently"}
					</button>
				</>
			}
		>
			<div className="sa-modal-note danger">
				{mode === "request" ? (
					<>
						<strong>{business.name}</strong> will be deleted for good after a 30-day waiting period, and only after a second confirmation. It can
						be cancelled until then.
					</>
				) : (
					<>
						This is the final step. All data of <strong>{business.name}</strong>, the logins of its staff and its exports are deleted for good.
						This cannot be undone. You need an export made and downloaded in the last 24 hours.
					</>
				)}
			</div>
			{mode === "request" && (
				<ReasonBox value={input.reason ?? ""} onChange={(reason) => setInput({ ...input, reason })} error={touched ? problems.reason : undefined} />
			)}
			<TextField
				label={`Type the business code (${business.code})`}
				required
				autoComplete="off"
				value={input.confirm_code}
				onChange={(event) => setInput({ ...input, confirm_code: event.target.value })}
				error={touched ? problems.confirm_code : undefined}
			/>
			<TextField
				label="Your password"
				type="password"
				required
				autoComplete="current-password"
				value={input.password}
				onChange={(event) => setInput({ ...input, password: event.target.value })}
				error={touched ? problems.password : undefined}
			/>
			{error && <Alert kind="error">{error}</Alert>}
		</Modal>
	)
}
