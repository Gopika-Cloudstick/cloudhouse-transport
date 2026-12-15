import { useState } from "react"

import { PERMISSIONS } from "@/core/permissions"
import { DIGIT_OPTIONS, nextNumberError, previewNumber } from "@/core/rules/settings-rules"
import { settingService } from "@/core/services/settingService"
import type { Setting } from "@/core/types/setting-types"
import { showToast } from "@/core/utils/toast"
import { useSetting } from "@/hooks/queries"
import { refreshAfter } from "@/hooks/query-client"
import { leave, useLeaveGuard, useSave } from "@/hooks/use-form-save"
import { usePermission, useUserId } from "@/hooks/use-session"
import { Button, SwitchRow } from "@/ui/controls"
import { NumberField, SelectField, TextField } from "@/ui/fields"
import { BackHeader, Card, FormPage, Loading, Notice, QueryGate, Screen } from "@/ui/layout"
import { Txt } from "@/ui/text"
import { NoAccess } from "./no-access"
import { useFresh } from "./use-fresh"

const TITLE = "Invoice numbering"

export function InvoiceNumberScreen() {
	const allowed = usePermission(PERMISSIONS.settingsManage)
	const query = useSetting()
	const fresh = useFresh(query)
	if (!allowed) return <NoAccess title={TITLE} />
	if (query.data && fresh) return <NumberForm setting={query.data} />
	return (
		<Screen header={<BackHeader title={TITLE} />}>
			<QueryGate query={query}>{() => <Loading />}</QueryGate>
		</Screen>
	)
}

function NumberForm({ setting }: { setting: Setting }) {
	const userId = useUserId()
	// the values the form opened with: a reload behind the form must not make it look changed
	const [start] = useState(setting)
	const [prefix, setPrefix] = useState(start.invoice_prefix)
	const [includeYear, setIncludeYear] = useState(start.invoice_include_year)
	const [digits, setDigits] = useState(start.invoice_padding)
	const [next, setNext] = useState(String(start.next_invoice_number))
	const [nextError, setNextError] = useState("")
	const { saving, error, save } = useSave()
	const dirty = prefix !== start.invoice_prefix || includeYear !== start.invoice_include_year || digits !== start.invoice_padding || next !== String(start.next_invoice_number)
	const { finish } = useLeaveGuard({ dirty, saving })

	const submit = async () => {
		const problem = nextNumberError(next)
		setNextError(problem)
		if (problem) return
		const saved = await save(async () => {
			await settingService.update(userId, { invoice_prefix: prefix, invoice_include_year: includeYear, invoice_padding: digits, next_invoice_number: Number(next) })
		})
		if (!saved) return
		void refreshAfter("settings")
		showToast("Invoice numbering saved")
		finish(leave)
	}

	return (
		<FormPage title={TITLE} onBack={leave} footer={<Button label={saving ? "Saving…" : "Save numbering"} busy={saving} onPress={() => void submit()} style={{ flex: 1 }} />}>
			<Card hero>
				<Txt v="muted">Next invoice will be</Txt>
				<Txt v="amountXL" style={{ fontSize: 26, marginTop: 4 }}>
					{previewNumber(prefix, includeYear, digits, Number(next))}
				</Txt>
			</Card>
			<Txt v="muted">Invoice numbers are created automatically and go up by one for every new invoice. This only affects new invoices; existing invoice numbers do not change.</Txt>
			{error ? <Notice tone="danger" text={error} /> : null}
			<TextField label="Prefix" maxLength={10} placeholder="e.g. INV" autoCapitalize="characters" autoCorrect={false} value={prefix} editable={!saving} onChangeText={setPrefix} />
			<SelectField label="Number of digits" value={String(digits)} options={DIGIT_OPTIONS.map((item) => ({ value: String(item), label: item + " digits" }))} disabled={saving} onChange={(value) => setDigits(Number(value))} />
			<NumberField
				label="Next invoice number *"
				whole
				value={next}
				error={nextError}
				editable={!saving}
				onChangeText={(value) => {
					setNext(value)
					setNextError("")
				}}
			/>
			<SwitchRow label="Include the year in the number" value={includeYear} disabled={saving} onChange={setIncludeYear} />
		</FormPage>
	)
}
