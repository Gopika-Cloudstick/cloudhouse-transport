import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import { toast } from "../../ui/toast"
import type { Member } from "../../api/types"
import { Alert, EmptyState, ErrorState, Loading } from "../../ui/Feedback"
import { TextField } from "../../ui/Form"
import { ConfirmWithReason, Modal, OneTimePassword } from "../../ui/Dialogs"
import { ActivePill, formatDateTime, roleLabel } from "../../ui/Status"
import { EMAIL, PHONE } from "../validation"

type Pending = { kind: "deactivate" | "reset"; member: Member } | null

/** The business's staff, in the console kit's panel and compact table (row actions as kit buttons, on the right). Staff
 * is the only business role, so there is nothing to promote or demote: people are added, deactivated, activated and
 * given a new password. */
export function UsersTab({ businessId }: { businessId: number }) {
	const queryClient = useQueryClient()
	const users = useQuery({ queryKey: ["users", businessId], queryFn: () => platformApi.users(businessId) })
	const [adding, setAdding] = useState(false)
	const [pending, setPending] = useState<Pending>(null)
	const [secret, setSecret] = useState<{ email: string; password: string } | null>(null)
	const refresh = () => {
		queryClient.invalidateQueries({ queryKey: ["users", businessId] })
		queryClient.invalidateQueries({ queryKey: ["business", businessId] })
		queryClient.invalidateQueries({ queryKey: ["audit"] })
	}
	const activate = useMutation({
		mutationFn: (m: Member) => platformApi.setUserStatus(businessId, m.id, true, ""),
		onSuccess: (m) => {
			toast.success(`${m.name} can sign in again`)
			refresh()
		},
		onError: (err) => toast.error(errorMessage(err)),
	})

	return (
		<div className="sa-panel">
			<div className="sa-panel-head">
				<h3>Staff</h3>
				<button type="button" className="sa-btn primary" onClick={() => setAdding(true)}>
					+ Add staff
				</button>
			</div>
			<p className="sa-hint">
				Everyone who works in the business is Staff and can use all of its app. A business always keeps at least one active staff member. Changes
				take effect at once: open sessions end.
			</p>
			{secret && (
				<div style={{ margin: "12px 0" }}>
					<OneTimePassword email={secret.email} password={secret.password} />
					<button type="button" className="sa-btn" onClick={() => setSecret(null)}>
						Done, hide the password
					</button>
				</div>
			)}
			{users.isPending ? (
				<Loading label="Loading staff" />
			) : users.isError ? (
				<ErrorState message={errorMessage(users.error)} onRetry={() => users.refetch()} />
			) : users.data.length === 0 ? (
				<EmptyState title="No staff yet." />
			) : (
				<div className="sa-panel-table">
					<table className="sa-table sa-table-compact">
						<thead>
							<tr>
								<th>Name</th>
								<th>Role</th>
								<th>Access</th>
								<th>Last sign-in</th>
								<th aria-label="Actions" />
							</tr>
						</thead>
						<tbody>
							{users.data.map((m) => (
								<tr key={m.id}>
									<td>
										<span className="sa-biz-name">{m.name}</span>
										<div className="sa-biz-sub">{m.email}</div>
									</td>
									<td>{roleLabel(m.role)}</td>
									<td>
										<ActivePill active={m.is_active} />
									</td>
									<td style={{ color: "var(--sa-muted)" }}>{formatDateTime(m.last_login_at)}</td>
									<td className="sa-actions">
										{m.is_active ? (
											<button type="button" className="sa-btn" onClick={() => setPending({ kind: "deactivate", member: m })}>
												Deactivate
											</button>
										) : (
											<button type="button" className="sa-btn" disabled={activate.isPending} onClick={() => activate.mutate(m)}>
												Activate
											</button>
										)}
										<button type="button" className="sa-btn" onClick={() => setPending({ kind: "reset", member: m })}>
											Reset password
										</button>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
			{adding && (
				<AddUser
					businessId={businessId}
					onClose={() => setAdding(false)}
					onAdded={(email, password) => {
						setAdding(false)
						setSecret({ email, password })
						toast.success("Staff member added")
						refresh()
					}}
				/>
			)}
			{pending?.kind === "deactivate" && (
				<ConfirmWithReason
					title={`Deactivate — ${pending.member.name}`}
					message={<>{pending.member.name} is signed out at once and cannot sign in until activated again.</>}
					confirmLabel="Deactivate"
					danger
					onClose={() => setPending(null)}
					onConfirm={async (reason) => {
						try {
							await platformApi.setUserStatus(businessId, pending.member.id, false, reason)
						} catch (err) {
							throw new Error(errorMessage(err))
						}
						toast.success(`${pending.member.name} was deactivated`)
						refresh()
					}}
				/>
			)}
			{pending?.kind === "reset" && (
				<ConfirmWithReason
					title={`Reset password — ${pending.member.name}`}
					message={<>A new password is generated for {pending.member.name} and shown once. Their open sessions end.</>}
					confirmLabel="Reset password"
					onClose={() => setPending(null)}
					onConfirm={async (reason) => {
						try {
							const result = await platformApi.resetPassword(businessId, pending.member.id, reason)
							setSecret({ email: pending.member.email, password: result.password })
						} catch (err) {
							throw new Error(errorMessage(err))
						}
						refresh()
					}}
				/>
			)}
		</div>
	)
}

function AddUser({ businessId, onClose, onAdded }: { businessId: number; onClose: () => void; onAdded: (email: string, password: string) => void }) {
	const [form, setForm] = useState({ name: "", email: "", phone: "" })
	const [errors, setErrors] = useState<Record<string, string>>({})
	const add = useMutation({
		mutationFn: () => platformApi.createUser(businessId, { ...form, name: form.name.trim(), email: form.email.trim() }),
		onSuccess: (result) => onAdded(result.user.email, result.password),
	})
	const submit = (event?: FormEvent) => {
		event?.preventDefault()
		const e: Record<string, string> = {}
		if (!form.name.trim()) e.name = "Name is mandatory"
		if (!EMAIL.test(form.email.trim())) e.email = "Enter a valid email"
		if (form.phone && !PHONE.test(form.phone.trim())) e.phone = "Exactly 10 digits"
		setErrors(e)
		if (Object.keys(e).length === 0) add.mutate()
	}
	return (
		<Modal
			title="Add staff"
			onClose={add.isPending ? () => {} : onClose}
			foot={
				<>
					<span className="sa-foot-spacer" />
					<button type="button" className="sa-btn" onClick={onClose} disabled={add.isPending}>
						Cancel
					</button>
					<button type="submit" form="add-user-form" className="sa-btn primary" disabled={add.isPending} aria-busy={add.isPending}>
						{add.isPending ? "Working…" : "Add staff"}
					</button>
				</>
			}
		>
			<form id="add-user-form" onSubmit={submit} noValidate>
				{add.isError && <Alert kind="error">{errorMessage(add.error)}</Alert>}
				<div className="sa-grid-2">
					<TextField label="Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={errors.name} />
					<TextField label="Email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} error={errors.email} />
					<TextField label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} error={errors.phone} />
				</div>
				<p className="sa-hint">They are added as Staff, the only business role, and get a one-time password to sign in with.</p>
			</form>
		</Modal>
	)
}
