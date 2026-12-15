import { useState } from "react"

import { authService } from "@/core/services/authService"
import { confirmPasswordError, passwordRuleError } from "@/core/utils/password"
import { showToast } from "@/core/utils/toast"
import { collectErrors } from "@/core/utils/validation"
import type { FormErrors } from "@/core/utils/validation"
import { replaceToken } from "@/features/auth/session"
import { leave, useLeaveGuard, useSave } from "@/hooks/use-form-save"
import { useUserId } from "@/hooks/use-session"
import { useAppSelector } from "@/store/store"
import { Button } from "@/ui/controls"
import { PasswordField } from "@/ui/fields"
import { FormPage, Notice } from "@/ui/layout"
import { Txt } from "@/ui/text"

type PasswordKey = "current" | "next" | "confirm"

/** Change your own password. Other devices are signed out; this one gets a fresh session. */
export function PasswordScreen() {
	const userId = useUserId()
	const email = useAppSelector((state) => state.auth.user?.email ?? "")
	const [form, setForm] = useState<Record<PasswordKey, string>>({ current: "", next: "", confirm: "" })
	const [errors, setErrors] = useState<FormErrors<PasswordKey>>({})
	const { saving, error, save } = useSave()
	const { finish } = useLeaveGuard({ dirty: form.current !== "" || form.next !== "" || form.confirm !== "", saving })

	const bind = (key: PasswordKey) => ({
		value: form[key],
		error: errors[key],
		editable: !saving,
		onChangeText: (value: string) => {
			setForm((current) => ({ ...current, [key]: value }))
			setErrors((current) => ({ ...current, [key]: undefined }))
		},
	})

	const submit = async () => {
		const found = collectErrors<PasswordKey>({
			current: form.current === "" ? "Current password is required" : "",
			next: form.next === "" ? "New password is required" : passwordRuleError(form.next, email) || (form.next === form.current ? "The new password must be different from the current one" : ""),
			confirm: form.confirm === "" ? "Please confirm the new password" : confirmPasswordError(form.next, form.confirm) && "The two new passwords do not match",
		})
		setErrors(found)
		if (Object.keys(found).length > 0) return
		const saved = await save(async () => {
			const token = await authService.changePassword(userId, { current_password: form.current, new_password: form.next, confirm_password: form.confirm })
			if (token) await replaceToken(token)
		})
		if (!saved) return
		setForm({ current: "", next: "", confirm: "" })
		showToast("Password updated. Other devices have been signed out")
		finish(leave)
	}

	return (
		<FormPage title="Change password" onBack={leave} footer={<Button label={saving ? "Saving…" : "Update password"} busy={saving} onPress={() => void submit()} style={{ flex: 1 }} />}>
			<Txt v="muted">Use at least 8 characters with a letter and a number. You will stay signed in on this device; other devices are signed out.</Txt>
			{error ? <Notice tone="danger" text={error} /> : null}
			<PasswordField label="Current password *" autoComplete="current-password" textContentType="password" {...bind("current")} />
			<PasswordField label="New password *" autoComplete="new-password" textContentType="newPassword" {...bind("next")} />
			<PasswordField label="Confirm new password *" autoComplete="new-password" textContentType="newPassword" {...bind("confirm")} />
		</FormPage>
	)
}
