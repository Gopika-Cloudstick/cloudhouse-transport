import { useEffect, useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import { toast } from "../../ui/toast"
import type { BusinessSettings } from "../../api/types"
import { Alert, ErrorState, Loading } from "../../ui/Feedback"
import { TextArea, TextField } from "../../ui/Form"
import { PREFIX } from "../validation"

type Form = Omit<BusinessSettings, "invoice_number_preview">

const TEXT: { key: keyof Form; label: string; max: number; area?: boolean; required?: boolean }[] = [
	{ key: "company_name", label: "Company name on invoices", max: 120, required: true },
	{ key: "company_address", label: "Address", max: 250, area: true },
	{ key: "company_phone", label: "Phone", max: 150 },
	{ key: "company_email", label: "Email", max: 120 },
	{ key: "company_trn", label: "Tax number", max: 30 },
	{ key: "tax_label", label: "Tax name", max: 20, required: true },
	{ key: "tax_id_label", label: "Tax number label", max: 20, required: true },
	{ key: "default_payment_terms", label: "Default payment terms", max: 200 },
	{ key: "invoice_footer_note", label: "Invoice footer note", max: 300, area: true },
	{ key: "bank_name", label: "Bank name", max: 100 },
	{ key: "bank_account_name", label: "Account holder", max: 120 },
	{ key: "bank_account_no", label: "Account number", max: 40 },
	{ key: "bank_iban", label: "IBAN", max: 40 },
	{ key: "bank_branch", label: "Branch", max: 100 },
	{ key: "bank_swift", label: "SWIFT code", max: 20 },
]

export function SettingsTab({ businessId }: { businessId: number }) {
	const queryClient = useQueryClient()
	const query = useQuery({ queryKey: ["settings", businessId], queryFn: () => platformApi.settings(businessId) })
	const [form, setForm] = useState<Form | null>(null)
	const [errors, setErrors] = useState<Record<string, string>>({})
	useEffect(() => {
		if (query.data) {
			const { invoice_number_preview: _preview, ...rest } = query.data
			void _preview
			setForm(rest)
		}
	}, [query.data])
	const save = useMutation({
		mutationFn: (body: Form) => platformApi.updateSettings(businessId, body),
		onSuccess: (saved) => {
			toast.success(`Settings saved. Next invoice: ${saved.invoice_number_preview}`)
			queryClient.setQueryData(["settings", businessId], saved)
			queryClient.invalidateQueries({ queryKey: ["audit"] })
		},
	})
	if (query.isPending || !form) return query.isError ? <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} /> : <Loading label="Loading settings" />
	const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm({ ...form, [key]: value })
	const submit = (event: FormEvent) => {
		event.preventDefault()
		const e: Record<string, string> = {}
		for (const field of TEXT) {
			const value = String(form[field.key] ?? "").trim()
			if (field.required && !value) e[field.key] = `${field.label} is mandatory`
			if (value.length > field.max) e[field.key] = `Up to ${field.max} characters`
		}
		if (!PREFIX.test(form.invoice_prefix.toUpperCase())) e.invoice_prefix = "Letters and numbers only, up to 10"
		if (form.invoice_padding < 1 || form.invoice_padding > 10) e.invoice_padding = "1 to 10"
		if (form.next_invoice_number < 1) e.next_invoice_number = "1 or more"
		setErrors(e)
		if (Object.keys(e).length === 0) save.mutate({ ...form, invoice_prefix: form.invoice_prefix.toUpperCase() })
	}
	return (
		<form className="sa-panel" onSubmit={submit} noValidate>
			<h3>Settings & invoice</h3>
			<p className="sa-hint">What is printed on this business's invoices. Its staff can change these in the app too.</p>
			{save.isError && <Alert kind="error">{errorMessage(save.error)}</Alert>}
			<h3>Invoice numbers</h3>
			<div className="sa-grid-2">
				<TextField label="Prefix" value={form.invoice_prefix} onChange={(e) => set("invoice_prefix", e.target.value.toUpperCase())} error={errors.invoice_prefix} />
				<TextField label="Digits" type="number" min={1} max={10} value={form.invoice_padding} onChange={(e) => set("invoice_padding", Number(e.target.value))} error={errors.invoice_padding} />
				<TextField label="Next number" type="number" min={1} value={form.next_invoice_number} onChange={(e) => set("next_invoice_number", Number(e.target.value))} error={errors.next_invoice_number} />
			</div>
			<label className="sa-check">
				<input type="checkbox" checked={form.invoice_include_year} onChange={(e) => set("invoice_include_year", e.target.checked)} />
				<span>Include the year in invoice numbers</span>
			</label>
			<p className="sa-hint">Current next invoice: {query.data?.invoice_number_preview}</p>
			<h3>Company, tax and bank details</h3>
			<div className="sa-grid-2">
				{TEXT.map((field) =>
					field.area ? (
						<TextArea key={field.key} label={field.label} required={field.required} rows={2} value={String(form[field.key] ?? "")} onChange={(e) => set(field.key, e.target.value as never)} error={errors[field.key]} />
					) : (
						<TextField key={field.key} label={field.label} required={field.required} value={String(form[field.key] ?? "")} onChange={(e) => set(field.key, e.target.value as never)} error={errors[field.key]} />
					),
				)}
			</div>
			<div className="sa-panel-actions">
				<button type="submit" className="sa-btn primary" disabled={save.isPending} aria-busy={save.isPending}>
					{save.isPending ? "Working…" : "Save settings"}
				</button>
			</div>
		</form>
	)
}
