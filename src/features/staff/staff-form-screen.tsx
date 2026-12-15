import { useState } from "react"

import { PERMISSIONS } from "@/core/permissions"
import { staffService } from "@/core/services/staffService"
import type { Staff, StaffPayload } from "@/core/types/staff-types"
import { getErrorMessage } from "@/core/utils/error"
import { showToast } from "@/core/utils/toast"
import { collectErrors, emailError, phoneError, requiredError } from "@/core/utils/validation"
import type { FormErrors } from "@/core/utils/validation"
import { refreshSession } from "@/features/auth/session"
import { NoAccess } from "@/features/settings/no-access"
import { useFresh } from "@/features/settings/use-fresh"
import { useStaff } from "@/hooks/queries"
import { refreshAfter } from "@/hooks/query-client"
import { leave, useLeaveGuard, useSave } from "@/hooks/use-form-save"
import { usePermission, useUserId } from "@/hooks/use-session"
import { Button } from "@/ui/controls"
import { PhoneField, TextField } from "@/ui/fields"
import { BackHeader, FormPage, Loading, Notice, QueryGate, Screen, StateMessage } from "@/ui/layout"
import { GeneratedPasswordSheet } from "./generated-password-sheet"
import type { GeneratedPassword } from "./generated-password-sheet"

type StaffField = "name" | "email" | "phone"

const EMPTY_FORM: StaffPayload = { name: "", email: "", phone: "", address: "", city: "", postal_code: "", state: "", country: "", is_active: true }

function toForm(staff: Staff | null): StaffPayload {
	if (!staff) return EMPTY_FORM
	const { name, email, phone, address, city, postal_code, state, country, is_active } = staff
	return { name, email, phone, address, city, postal_code, state, country, is_active }
}

export function StaffNewScreen() {
	const allowed = usePermission(PERMISSIONS.staffManage)
	return allowed ? <StaffForm staff={null} /> : <NoAccess title="Add staff member" />
}

export function StaffEditScreen({ staffId }: { staffId: number }) {
	const title = "Edit staff member"
	const allowed = usePermission(PERMISSIONS.staffManage)
	const query = useStaff()
	const fresh = useFresh(query)
	const member = query.data?.find((other) => other.id === staffId)
	if (!allowed) return <NoAccess title={title} />
	if (fresh && member && member.role !== "admin") return <StaffForm staff={member} />
	return (
		<Screen header={<BackHeader title={title} />}>
			<QueryGate query={query}>{() => (fresh ? <StateMessage icon="alert" text={member ? "The admin account cannot be edited here" : "This staff member no longer exists"} /> : <Loading />)}</QueryGate>
		</Screen>
	)
}

/** There is no password field: the server generates the password when the staff member is added. */
function StaffForm({ staff }: { staff: Staff | null }) {
	const userId = useUserId()
	const [start] = useState(() => toForm(staff))
	const [form, setForm] = useState(start)
	const [errors, setErrors] = useState<FormErrors<StaffField>>({})
	// kept only in this screen: leaving it removes the app's only copy of the password
	const [generated, setGenerated] = useState<GeneratedPassword | null>(null)
	const [checking, setChecking] = useState(false)
	const [addedUnseen, setAddedUnseen] = useState(false)
	const { saving, error, unconfirmed, save, reset, setError } = useSave()
	const dirty = !generated && !addedUnseen && (Object.keys(start) as (keyof StaffPayload)[]).some((key) => form[key] !== start[key])
	const { finish } = useLeaveGuard({ dirty, saving })

	const bind = (key: Exclude<keyof StaffPayload, "is_active">) => ({
		value: form[key],
		error: errors[key as StaffField],
		// after an unanswered save the details stay as they were sent, so Check looks for the right person
		editable: !saving && !unconfirmed && !addedUnseen,
		onChangeText: (value: string) => {
			setForm((current) => ({ ...current, [key]: value }))
			setErrors((current) => (current[key as StaffField] ? { ...current, [key]: undefined } : current))
		},
	})

	const update = async (member: Staff) => {
		const saved = await save(async () => {
			showToast((await staffService.update(userId, member.id, form)).message)
		})
		if (!saved) return
		void refreshAfter("staff")
		// editing your own details: the name and email shown in the app follow
		if (member.id === userId) void refreshSession()
		finish(leave)
	}

	const create = async () => {
		const saved = await save(async () => {
			const result = await staffService.create(userId, form)
			setGenerated({ name: result.staff.name, email: result.staff.email, password: result.password })
			showToast(result.message)
		}, true)
		if (saved) void refreshAfter("staff")
	}

	const submit = () => {
		const found = collectErrors<StaffField>({
			name: requiredError(form.name, "Full name"),
			email: emailError(form.email, true),
			phone: phoneError(form.phone, true),
		})
		setErrors(found)
		if (Object.keys(found).length > 0) return
		void (staff ? update(staff) : create())
	}

	const check = async () => {
		setChecking(true)
		try {
			const list = (await staffService.list(userId)) ?? []
			const email = form.email.trim().toLowerCase()
			void refreshAfter("staff")
			reset()
			if (list.some((member) => member.email.trim().toLowerCase() === email)) setAddedUnseen(true)
			else showToast("The staff member was not added. You can try again")
		} catch (problem) {
			setError(getErrorMessage(problem))
		}
		setChecking(false)
	}

	const footer = addedUnseen ? (
		<Button label="Back to staff" onPress={() => finish(leave)} style={{ flex: 1 }} />
	) : (
		<Button label={saving ? "Saving…" : staff ? "Save changes" : "Add staff"} busy={saving} disabled={unconfirmed} onPress={submit} style={{ flex: 1 }} />
	)
	const invalid = Object.values(errors).filter(Boolean)

	return (
		<FormPage title={staff ? "Edit staff member" : "Add staff member"} onBack={leave} footer={footer}>
			{!staff && !addedUnseen ? <Notice tone="accent" icon="key" text="A password is generated automatically when you add the staff member. It is shown once, so you can give it to them." /> : null}
			<TextField label="Full name *" maxLength={100} autoCapitalize="words" {...bind("name")} />
			<TextField label="Email *" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="off" {...bind("email")} />
			<PhoneField label="Phone *" {...bind("phone")} />
			<TextField label="Country" autoCapitalize="words" {...bind("country")} />
			<TextField label="Address" {...bind("address")} />
			<TextField label="City" autoCapitalize="words" {...bind("city")} />
			<TextField label="Pin / Postal code" {...bind("postal_code")} />
			<TextField label="State" autoCapitalize="words" {...bind("state")} />
			{addedUnseen ? (
				<Notice tone="success" icon="check" text={`${form.name.trim()} was added, but the generated password did not reach this phone and cannot be shown again. Use “Reset password” in the staff list to set one.`} />
			) : error ? (
				<Notice tone={unconfirmed ? "warning" : "danger"} text={error}>
					{unconfirmed ? <Button small kind="outline" label={checking ? "Checking…" : "Check"} busy={checking} onPress={() => void check()} /> : null}
				</Notice>
			) : invalid.length > 0 ? (
				<Notice tone="danger" text={invalid.join(". ")} />
			) : null}
			{generated ? <GeneratedPasswordSheet details={generated} onDone={() => finish(leave)} /> : null}
		</FormPage>
	)
}
