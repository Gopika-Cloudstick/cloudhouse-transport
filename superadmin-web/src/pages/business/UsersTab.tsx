import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import type { Member, Role } from "../../api/types"
import { Alert, EmptyState, ErrorState, Loading } from "../../ui/Feedback"
import { Button, SelectField, TextField } from "../../ui/Form"
import { ConfirmWithReason, Modal, OneTimePassword } from "../../ui/Dialogs"
import { ActivePill, formatDateTime, roleLabel } from "../../ui/Status"
import { EMAIL, PHONE } from "../validation"

type Pending = { kind: "deactivate" | "reset"; member: Member } | null

export function UsersTab({ businessId }: { businessId: number }) {
	const queryClient = useQueryClient()
	const users = useQuery({ queryKey: ["users", businessId], queryFn: () => platformApi.users(businessId) })
	const [adding, setAdding] = useState(false)
	const [pending, setPending] = useState<Pending>(null)
	const [secret, setSecret] = useState<{ email: string; password: string } | null>(null)
	const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null)
	const refresh = () => {
		queryClient.invalidateQueries({ queryKey: ["users", businessId] })
		queryClient.invalidateQueries({ queryKey: ["business", businessId] })
		queryClient.invalidateQueries({ queryKey: ["audit"] })
	}
	const activate = useMutation({
		mutationFn: (m: Member) => platformApi.setUserStatus(businessId, m.id, true, ""),
		onSuccess: (m) => {
			setMessage({ kind: "success", text: `${m.name} can sign in again` })
			refresh()
		},
		onError: (err) => setMessage({ kind: "error", text: errorMessage(err) }),
	})
	const changeRole = useMutation({
		mutationFn: ({ m, role }: { m: Member; role: Role }) => platformApi.setUserRole(businessId, m.id, role),
		onSuccess: (m) => {
			setMessage({ kind: "success", text: `${m.name} is now ${roleLabel(m.role)}` })
			refresh()
		},
		onError: (err) => setMessage({ kind: "error", text: errorMessage(err) }),
	})

	return (
		<section className="card">
			<div className="card-head">
				<h2>Users</h2>
				<Button onClick={() => setAdding(true)}>Add user</Button>
			</div>
			<p className="muted small">A business always keeps at least one active Business Admin. Changes take effect at once: open sessions end.</p>
			{message && (
				<Alert kind={message.kind} onClose={() => setMessage(null)}>
					{message.text}
				</Alert>
			)}
			{secret && (
				<div style={{ marginBottom: 14 }}>
					<OneTimePassword email={secret.email} password={secret.password} />
					<Button kind="ghost" onClick={() => setSecret(null)}>
						Done, hide the password
					</Button>
				</div>
			)}
			{users.isPending ? (
				<Loading label="Loading users" />
			) : users.isError ? (
				<ErrorState message={errorMessage(users.error)} onRetry={() => users.refetch()} />
			) : users.data.length === 0 ? (
				<EmptyState title="No users yet" />
			) : (
				<div className="table-wrap">
					<table>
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
										{m.name}
										<div className="muted small">{m.email}</div>
									</td>
									<td>{roleLabel(m.role)}</td>
									<td>
										<ActivePill active={m.is_active} />
									</td>
									<td className="muted small">{formatDateTime(m.last_login_at)}</td>
									<td>
										<div className="actions">
											{m.is_active ? (
												<Button kind="ghost" onClick={() => setPending({ kind: "deactivate", member: m })}>
													Deactivate
												</Button>
											) : (
												<Button kind="ghost" busy={activate.isPending} onClick={() => activate.mutate(m)}>
													Activate
												</Button>
											)}
											<Button kind="ghost" busy={changeRole.isPending} onClick={() => {
													const role: Role = m.role === "admin" ? "mechanic" : "admin"
													// a role change signs the user out everywhere: never on a stray click
													if (window.confirm(`Make ${m.name} ${roleLabel(role)}? They are signed out and sign in again with the new role.`)) changeRole.mutate({ m, role })
												}}>
												{m.role === "admin" ? "Make staff" : "Make admin"}
											</Button>
											<Button kind="ghost" onClick={() => setPending({ kind: "reset", member: m })}>
												Reset password
											</Button>
										</div>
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
						setMessage({ kind: "success", text: "User added" })
						refresh()
					}}
				/>
			)}
			{pending?.kind === "deactivate" && (
				<ConfirmWithReason
					title="Deactivate user"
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
						setMessage({ kind: "success", text: `${pending.member.name} was deactivated` })
						refresh()
					}}
				/>
			)}
			{pending?.kind === "reset" && (
				<ConfirmWithReason
					title="Reset password"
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
		</section>
	)
}

function AddUser({ businessId, onClose, onAdded }: { businessId: number; onClose: () => void; onAdded: (email: string, password: string) => void }) {
	const [form, setForm] = useState({ name: "", email: "", phone: "", role: "mechanic" as Role })
	const [errors, setErrors] = useState<Record<string, string>>({})
	const add = useMutation({
		mutationFn: () => platformApi.createUser(businessId, { ...form, name: form.name.trim(), email: form.email.trim() }),
		onSuccess: (result) => onAdded(result.user.email, result.password),
	})
	const submit = (event: FormEvent) => {
		event.preventDefault()
		const e: Record<string, string> = {}
		if (!form.name.trim()) e.name = "Name is mandatory"
		if (!EMAIL.test(form.email.trim())) e.email = "Enter a valid email"
		if (form.phone && !PHONE.test(form.phone.trim())) e.phone = "Exactly 10 digits"
		setErrors(e)
		if (Object.keys(e).length === 0) add.mutate()
	}
	return (
		<Modal title="Add user" onClose={add.isPending ? () => {} : onClose}>
			<form onSubmit={submit} noValidate>
				{add.isError && <Alert kind="error">{errorMessage(add.error)}</Alert>}
				<TextField label="Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={errors.name} />
				<TextField label="Email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} error={errors.email} />
				<TextField label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} error={errors.phone} />
				<SelectField
					label="Role"
					value={form.role}
					options={[
						{ value: "mechanic", label: "Staff" },
						{ value: "admin", label: "Business Admin" },
					]}
					onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
				/>
				<div className="modal-actions">
					<Button kind="secondary" onClick={onClose} disabled={add.isPending}>
						Cancel
					</Button>
					<Button type="submit" busy={add.isPending}>
						Add user
					</Button>
				</div>
			</form>
		</Modal>
	)
}
