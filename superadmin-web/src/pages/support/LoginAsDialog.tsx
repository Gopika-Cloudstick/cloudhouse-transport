import { useEffect, useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import type { LoginAsResult, SupportMode } from "../../api/types"
import { Modal } from "../../ui/Dialogs"
import { Alert, Loading } from "../../ui/Feedback"
import { Button, SelectField, TextArea, TextField } from "../../ui/Form"
import { roleLabel } from "../../ui/Status"

export const MIN_SUPPORT_REASON = 10

export interface LoginAsForm {
	targetUserId: string
	mode: SupportMode
	reason: string
	writeReason: string
	password: string
}

/** Problems with the form, by field; empty when it can be sent. The server checks the same rules again. */
export function loginAsProblems(form: LoginAsForm): Partial<Record<keyof LoginAsForm, string>> {
	const problems: Partial<Record<keyof LoginAsForm, string>> = {}
	if (form.reason.trim().length < MIN_SUPPORT_REASON) problems.reason = `Give a reason of at least ${MIN_SUPPORT_REASON} characters`
	if (form.mode === "write") {
		if (form.writeReason.trim().length < MIN_SUPPORT_REASON) problems.writeReason = `Say why changes are needed (at least ${MIN_SUPPORT_REASON} characters)`
		if (!form.password) problems.password = "Enter your password to allow changes"
	}
	return problems
}

function useCountdown(until: string | undefined): number {
	const [now, setNow] = useState(() => Date.now())
	useEffect(() => {
		if (!until) return
		const timer = setInterval(() => setNow(Date.now()), 1000)
		return () => clearInterval(timer)
	}, [until])
	if (!until) return 0
	return Math.max(0, Math.round((new Date(until.endsWith("Z") ? until : `${until}Z`).getTime() - now) / 1000))
}

/** Shows the one-time code once, with the time left to use it. */
export function SupportCode({ result }: { result: LoginAsResult }) {
	const left = useCountdown(result.code_expires_at)
	const { session } = result
	return (
		<div>
			<Alert kind="warning">
				You are about to act as <strong>{session.target_name}</strong> ({session.target_email}, {roleLabel(session.target_role)}) in{" "}
				<strong>{session.business_name}</strong>, {session.mode === "write" ? "with permission to change data" : "read-only"}. Everything you do is recorded and the business can see it.
			</Alert>
			<p>In the CloudHouse Transport app, choose <strong>Support sign-in</strong> and enter:</p>
			<div className="support-code" aria-label="One-time code">
				{result.code}
			</div>
			<p className="small muted" role="timer">
				{left > 0 ? `The code works once, for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} more.` : "The code has expired. Ask for a new one."} The session then lasts at most 60 minutes. This code is not shown again.
			</p>
		</div>
	)
}

export function LoginAsDialog({ businessId, onClose }: { businessId: number; onClose: () => void }) {
	const queryClient = useQueryClient()
	const users = useQuery({ queryKey: ["users", businessId], queryFn: () => platformApi.users(businessId) })
	const [form, setForm] = useState<LoginAsForm>({ targetUserId: "", mode: "read", reason: "", writeReason: "", password: "" })
	const [touched, setTouched] = useState(false)
	const problems = loginAsProblems(form)
	const start = useMutation({
		mutationFn: () =>
			platformApi.loginAs(businessId, {
				target_user_id: form.targetUserId ? Number(form.targetUserId) : undefined,
				mode: form.mode,
				reason: form.reason.trim(),
				write_reason: form.mode === "write" ? form.writeReason.trim() : undefined,
				password: form.mode === "write" ? form.password : undefined,
			}),
		onSuccess: () => {
			setForm((f) => ({ ...f, password: "" }))
			queryClient.invalidateQueries({ queryKey: ["support"] })
			queryClient.invalidateQueries({ queryKey: ["audit"] })
		},
	})
	const set = (patch: Partial<LoginAsForm>) => setForm((f) => ({ ...f, ...patch }))
	const submit = (event: FormEvent) => {
		event.preventDefault()
		setTouched(true)
		if (Object.keys(problems).length === 0) start.mutate()
	}
	const active = (users.data ?? []).filter((u) => u.is_active)
	return (
		<Modal title={start.data ? "Login-as code" : "Login as a member"} onClose={start.isPending ? () => {} : onClose}>
			{start.data ? (
				<>
					<SupportCode result={start.data} />
					<div className="actions">
						<Button onClick={onClose}>Done</Button>
					</div>
				</>
			) : users.isPending ? (
				<Loading label="Loading members" />
			) : (
				<form onSubmit={submit} noValidate>
					{start.isError && <Alert kind="error">{errorMessage(start.error)}</Alert>}
					{users.isError && <Alert kind="error">{errorMessage(users.error)}</Alert>}
					{active.length === 0 && !users.isError && <Alert kind="warning">This business has no active member to act as.</Alert>}
					<SelectField
						label="Act as"
						value={form.targetUserId}
						onChange={(e) => set({ targetUserId: e.target.value })}
						options={[{ value: "", label: "The first Business Admin" }, ...active.map((u) => ({ value: String(u.id), label: `${u.name} · ${u.email} · ${roleLabel(u.role)}` }))]}
						hint="You see and can do only what this member may do, in this business only."
					/>
					<SelectField
						label="Access"
						value={form.mode}
						onChange={(e) => set({ mode: e.target.value as SupportMode })}
						options={[
							{ value: "read", label: "Read-only (recommended)" },
							{ value: "write", label: "Allow changes" },
						]}
						hint="Passwords and staff accounts can never be changed in a support session."
					/>
					<TextArea label="Reason" required value={form.reason} onChange={(e) => set({ reason: e.target.value })} error={touched ? problems.reason : undefined} hint="Shown to the business and kept in the activity log." />
					{form.mode === "write" && (
						<>
							<TextArea
								label="Why are changes needed?"
								required
								value={form.writeReason}
								onChange={(e) => set({ writeReason: e.target.value })}
								error={touched ? problems.writeReason : undefined}
							/>
							<TextField
								label="Your password"
								type="password"
								autoComplete="current-password"
								required
								value={form.password}
								onChange={(e) => set({ password: e.target.value })}
								error={touched ? problems.password : undefined}
							/>
						</>
					)}
					<div className="actions">
						<Button type="submit" kind={form.mode === "write" ? "danger" : "primary"} busy={start.isPending} disabled={active.length === 0}>
							Get a one-time code
						</Button>
						<Button kind="secondary" onClick={onClose} disabled={start.isPending}>
							Cancel
						</Button>
					</div>
				</form>
			)}
		</Modal>
	)
}
