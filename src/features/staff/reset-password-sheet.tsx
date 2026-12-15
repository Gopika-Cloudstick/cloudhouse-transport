import { useState } from "react"

import { staffService } from "@/core/services/staffService"
import type { Staff } from "@/core/types/staff-types"
import { PASSWORD_MIN, confirmPasswordError, passwordRuleError } from "@/core/utils/password"
import { showToast } from "@/core/utils/toast"
import { useSave } from "@/hooks/use-form-save"
import { useUserId } from "@/hooks/use-session"
import { Button } from "@/ui/controls"
import { PasswordField } from "@/ui/fields"
import { Notice } from "@/ui/layout"
import { Sheet } from "@/ui/sheet"
import { Txt } from "@/ui/text"

/** Sets a typed password for a staff member, who is then signed out on every device. */
export function ResetPasswordSheet({ member, onClose }: { member: Staff; onClose: () => void }) {
	const userId = useUserId()
	const [password, setPassword] = useState("")
	const [confirm, setConfirm] = useState("")
	const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({})
	const { saving, error, save } = useSave()

	const submit = async () => {
		const found = { password: passwordRuleError(password, member.email) || undefined, confirm: confirmPasswordError(password, confirm) || undefined }
		setErrors(found)
		if (found.password || found.confirm) return
		if (!(await save(() => staffService.resetPassword(userId, member.id, password)))) return
		showToast(`Password changed for ${member.name}`)
		onClose()
	}

	return (
		<Sheet title="Reset password" onClose={onClose} locked={saving}>
			<Txt v="muted">{`New password for ${member.name}. Their current password stops working and they are signed out on every device.`}</Txt>
			<PasswordField
				label="New password *"
				autoComplete="new-password"
				maxLength={72}
				value={password}
				error={errors.password}
				editable={!saving}
				onChangeText={(value) => {
					setPassword(value)
					setErrors((current) => ({ ...current, password: undefined }))
				}}
			/>
			<PasswordField
				label="Confirm new password *"
				autoComplete="new-password"
				maxLength={72}
				value={confirm}
				error={errors.confirm}
				editable={!saving}
				onChangeText={(value) => {
					setConfirm(value)
					setErrors((current) => ({ ...current, confirm: undefined }))
				}}
			/>
			<Txt v="caption">{`At least ${PASSWORD_MIN} characters, with a letter and a number. Not the same as their email address.`}</Txt>
			{error ? <Notice tone="danger" text={error} /> : null}
			<Button label={saving ? "Saving…" : "Set password"} busy={saving} onPress={() => void submit()} />
		</Sheet>
	)
}
