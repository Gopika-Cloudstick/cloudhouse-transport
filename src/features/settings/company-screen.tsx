import { useState } from "react"

import { PERMISSIONS } from "@/core/permissions"
import { settingService } from "@/core/services/settingService"
import type { CompanyDetails, Setting } from "@/core/types/setting-types"
import { showToast } from "@/core/utils/toast"
import { collectErrors, emailError, requiredError } from "@/core/utils/validation"
import type { FormErrors } from "@/core/utils/validation"
import { useSetting } from "@/hooks/queries"
import { refreshAfter } from "@/hooks/query-client"
import { leave, useLeaveGuard, useSave } from "@/hooks/use-form-save"
import { usePermission, useUserId } from "@/hooks/use-session"
import { Button } from "@/ui/controls"
import { TextField } from "@/ui/fields"
import { BackHeader, FormPage, Loading, Notice, QueryGate, Screen, SectionHeader } from "@/ui/layout"
import { Txt } from "@/ui/text"
import { NoAccess } from "./no-access"
import { useFresh } from "./use-fresh"

type CompanyField = "company_name" | "company_email"

const TITLE = "Company & bank details"

function pickCompany(setting: Setting): CompanyDetails {
	return {
		company_name: setting.company_name,
		company_address: setting.company_address,
		company_phone: setting.company_phone,
		company_email: setting.company_email,
		company_trn: setting.company_trn,
		bank_name: setting.bank_name,
		bank_account_name: setting.bank_account_name,
		bank_account_no: setting.bank_account_no,
		bank_iban: setting.bank_iban,
		bank_branch: setting.bank_branch,
		bank_swift: setting.bank_swift,
	}
}

export function CompanyScreen() {
	const allowed = usePermission(PERMISSIONS.settingsManage)
	const query = useSetting()
	const fresh = useFresh(query)
	if (!allowed) return <NoAccess title={TITLE} />
	if (query.data && fresh) return <CompanyForm setting={query.data} />
	return (
		<Screen header={<BackHeader title={TITLE} />}>
			<QueryGate query={query}>{() => <Loading />}</QueryGate>
		</Screen>
	)
}

function CompanyForm({ setting }: { setting: Setting }) {
	const userId = useUserId()
	const [start] = useState(() => pickCompany(setting))
	const [form, setForm] = useState(start)
	const [errors, setErrors] = useState<FormErrors<CompanyField>>({})
	const { saving, error, save } = useSave()
	const dirty = (Object.keys(start) as (keyof CompanyDetails)[]).some((key) => form[key] !== start[key])
	const { finish } = useLeaveGuard({ dirty, saving })

	const bind = (key: keyof CompanyDetails) => ({
		value: form[key],
		error: errors[key as CompanyField],
		editable: !saving,
		onChangeText: (value: string) => {
			setForm((current) => ({ ...current, [key]: value }))
			setErrors((current) => (current[key as CompanyField] ? { ...current, [key]: undefined } : current))
		},
	})

	const submit = async () => {
		const found = collectErrors<CompanyField>({
			company_name: requiredError(form.company_name, "Company name"),
			company_email: emailError(form.company_email),
		})
		setErrors(found)
		if (Object.keys(found).length > 0) return
		const saved = await save(async () => {
			await settingService.update(userId, form)
		})
		if (!saved) return
		void refreshAfter("settings")
		showToast("Company details saved")
		finish(leave)
	}

	// the form is long: problems are repeated at the top and next to Save, where they are always seen
	const invalid = Object.values(errors).filter(Boolean)
	return (
		<FormPage title={TITLE} onBack={leave} footer={<Button label={saving ? "Saving…" : "Save details"} busy={saving} onPress={() => void submit()} style={{ flex: 1 }} />}>
			<Txt v="muted">Printed on every invoice: the seller block at the top and the bank details at the bottom. Changes apply to all invoices, including ones already created.</Txt>
			<SectionHeader title="Company" />
			<TextField label="Company name *" maxLength={120} {...bind("company_name")} />
			<TextField label="TRN" maxLength={30} {...bind("company_trn")} />
			<TextField label="Address" maxLength={250} {...bind("company_address")} />
			<TextField label="Email" maxLength={120} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} {...bind("company_email")} />
			<TextField label="Phone" maxLength={150} hint="Separate several numbers with commas" {...bind("company_phone")} />
			<SectionHeader title="Bank" />
			<TextField label="Bank name" maxLength={100} {...bind("bank_name")} />
			<TextField label="Branch" maxLength={100} {...bind("bank_branch")} />
			<TextField label="Account holder" maxLength={120} placeholder="Defaults to the company name" {...bind("bank_account_name")} />
			<TextField label="Account number" maxLength={40} autoCorrect={false} {...bind("bank_account_no")} />
			<TextField label="IBAN" maxLength={40} autoCapitalize="characters" autoCorrect={false} {...bind("bank_iban")} />
			<TextField label="SWIFT code" maxLength={20} autoCapitalize="characters" autoCorrect={false} {...bind("bank_swift")} />
			{error || invalid.length > 0 ? <Notice tone="danger" text={error || invalid.join(". ")} /> : null}
		</FormPage>
	)
}
