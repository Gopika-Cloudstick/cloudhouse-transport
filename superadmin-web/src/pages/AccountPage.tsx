import { useState, type FormEvent } from "react"
import { useMutation } from "@tanstack/react-query"
import { platformApi } from "../api/platform"
import { errorMessage } from "../api/client"
import { toast } from "../ui/toast"
import { useSession } from "../auth/session"
import { Alert } from "../ui/Feedback"
import { Button, TextField } from "../ui/Form"
import { formatDateTime } from "../ui/Status"
import { passwordProblem } from "./validation"

export function AccountPage() {
	const { admin, replaceToken } = useSession()
	const [form, setForm] = useState({ current: "", next: "", confirm: "" })
	const [errors, setErrors] = useState<Record<string, string>>({})
	const change = useMutation({
		mutationFn: () => platformApi.changePassword(form.current, form.next, form.confirm),
		onSuccess: (result) => {
			toast.success("Password changed")
			if (result?.token) replaceToken(result.token)
			setForm({ current: "", next: "", confirm: "" })
		},
	})
	const submit = (event: FormEvent) => {
		event.preventDefault()
		const e: Record<string, string> = {}
		if (!form.current) e.current = "Enter your current password"
		const problem = passwordProblem(form.next, admin?.email ?? "")
		if (problem) e.next = problem
		if (form.confirm !== form.next) e.confirm = "The two new passwords do not match"
		setErrors(e)
		if (Object.keys(e).length === 0) change.mutate()
	}
	return (
		<>
			<p className="sa-hint" style={{ marginBottom: 12 }}>
				Signed in as {admin?.email} · last sign-in {formatDateTime(admin?.last_login_at)}
			</p>
			<form className="sa-panel" style={{ maxWidth: 520 }} onSubmit={submit} noValidate>
				<h3>Change password</h3>
				<span className="sa-hint">At least 12 characters with a letter and a number. Your other console sessions end.</span>
				{change.isError && <Alert kind="error">{errorMessage(change.error)}</Alert>}
				<TextField label="Current password" type="password" autoComplete="current-password" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} error={errors.current} />
				<TextField label="New password" type="password" autoComplete="new-password" value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} error={errors.next} />
				<TextField label="Repeat new password" type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} error={errors.confirm} />
				<Button type="submit" busy={change.isPending}>
					Change password
				</Button>
			</form>
		</>
	)
}
