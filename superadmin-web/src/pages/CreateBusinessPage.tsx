import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate } from "react-router-dom"
import { platformApi } from "../api/platform"
import { errorMessage } from "../api/client"
import type { ProvisionInput, ProvisionResult } from "../api/types"
import { useSession } from "../auth/session"
import { Alert, ErrorState, Loading } from "../ui/Feedback"
import { Button, SelectField, TextArea, TextField } from "../ui/Form"
import { OneTimePassword } from "../ui/Dialogs"
import { ModulePicker } from "./ModulePicker"
import { CODE, COUNTRY, EMAIL, PHONE, PREFIX, slugify, timezones } from "./validation"

const STEPS = ["Business & locale", "Contact", "Modules", "Business Admin", "Review"] as const

const empty: ProvisionInput = {
	name: "",
	code: "",
	contact_name: "",
	contact_email: "",
	contact_phone: "",
	address: "",
	country: "AE",
	currency: "AED",
	timezone: "Asia/Dubai",
	tax_label: "VAT",
	tax_id_label: "TRN",
	invoice_prefix: "INV",
	modules: [],
	admin: { name: "", email: "", phone: "" },
}

type Errors = Partial<Record<string, string>>

/** Checks one step of the wizard; returns the problems by field. Exported for tests. */
export function validateStep(step: number, input: ProvisionInput): Errors {
	const e: Errors = {}
	if (step === 0) {
		if (!input.name.trim()) e.name = "Business name is mandatory"
		else if (input.name.trim().length > 120) e.name = "Business name can be up to 120 characters"
		const code = input.code || slugify(input.name)
		if (!CODE.test(code)) e.code = "2 to 40 lower-case letters, numbers or dashes"
		if (!COUNTRY.test(input.country)) e.country = "Two-letter country code, such as AE"
		if (!input.currency) e.currency = "Choose a currency"
		if (!input.timezone) e.timezone = "Choose a time zone"
		if (!input.tax_label.trim() || input.tax_label.length > 20) e.tax_label = "1 to 20 characters"
		if (!input.tax_id_label.trim() || input.tax_id_label.length > 20) e.tax_id_label = "1 to 20 characters"
		if (!PREFIX.test(input.invoice_prefix) || !input.invoice_prefix) e.invoice_prefix = "Letters and numbers only, up to 10"
	}
	if (step === 1) {
		if (input.contact_email && !EMAIL.test(input.contact_email.trim())) e.contact_email = "Enter a valid email"
	}
	if (step === 3) {
		if (!input.admin.name.trim()) e.admin_name = "Name is mandatory"
		if (!EMAIL.test(input.admin.email.trim())) e.admin_email = "Enter a valid email"
		if (input.admin.phone && !PHONE.test(input.admin.phone.trim())) e.admin_phone = "Exactly 10 digits"
	}
	return e
}

export function CreateBusinessPage() {
	const navigate = useNavigate()
	const queryClient = useQueryClient()
	const { currencies } = useSession()
	const [step, setStep] = useState(0)
	const [input, setInput] = useState<ProvisionInput>(empty)
	const [errors, setErrors] = useState<Errors>({})
	const [result, setResult] = useState<ProvisionResult | null>(null)
	const catalog = useQuery({ queryKey: ["module-catalog"], queryFn: platformApi.moduleCatalog })
	const zones = useMemo(() => timezones(), [])
	const create = useMutation({
		mutationFn: (body: ProvisionInput) => platformApi.createBusiness(body),
		onSuccess: (created) => {
			setResult(created)
			queryClient.invalidateQueries({ queryKey: ["businesses"] })
			queryClient.invalidateQueries({ queryKey: ["dashboard"] })
		},
	})

	const set = <K extends keyof ProvisionInput>(key: K, value: ProvisionInput[K]) => setInput((prev) => ({ ...prev, [key]: value }))
	const setAdmin = (key: keyof ProvisionInput["admin"], value: string) => setInput((prev) => ({ ...prev, admin: { ...prev.admin, [key]: value } }))
	const modules = input.modules.length ? input.modules : (catalog.data ?? []).filter((m) => m.enabled || m.core).map((m) => m.key)

	const next = () => {
		const found = validateStep(step, input)
		setErrors(found)
		if (Object.keys(found).length === 0) setStep(step + 1)
	}
	const submit = () => {
		for (let s = 0; s < 4; s++) {
			const found = validateStep(s, input)
			if (Object.keys(found).length) {
				setErrors(found)
				setStep(s)
				return
			}
		}
		create.mutate({ ...input, code: input.code || slugify(input.name), modules })
	}

	if (result) {
		return (
			<>
				<section className="sa-panel sa-wizard-panel">
					<h3>{result.business.name} is ready</h3>
					<p className="sa-hint" style={{ marginBottom: 14 }}>
						The business, its settings, expense categories, modules and first Business Admin were created.
					</p>
					<Alert kind="success">Business created.</Alert>
					<OneTimePassword email={result.admin.email} password={result.password} />
					<div className="actions" style={{ marginTop: 16 }}>
						<Button onClick={() => navigate(`/businesses/${result.business.id}`)}>Open the business</Button>
						<Button
							kind="secondary"
							onClick={() => {
								setResult(null)
								setInput(empty)
								setStep(0)
								create.reset()
							}}
						>
							Create another
						</Button>
					</div>
				</section>
			</>
		)
	}

	const currencyOptions = (currencies.length ? currencies : [{ code: "AED", name: "UAE Dirham" }]).map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` }))

	return (
		<>
			<section className="sa-panel sa-wizard-panel">
				<p className="sa-hint">
					Everything is created together; if anything fails, nothing is saved. <Link to="/">Back to businesses</Link>
				</p>
				{/* the kit's numbered step rail */}
				<ol className="sa-steps" aria-label="Steps">
					{STEPS.map((label, i) => (
						<li key={label} className={`sa-step${i === step ? " active" : ""}${i < step ? " done" : ""}`} aria-current={i === step ? "step" : undefined}>
							<span className="sa-step-n">{i + 1}</span>
							<span className="sa-step-label">{label}</span>
						</li>
					))}
				</ol>
				<div className="sa-wizard-body">
				{step === 0 && (
					<>
						<h2>Business & locale</h2>
						<div className="sa-grid-2">
							<TextField label="Business name" required value={input.name} onChange={(e) => set("name", e.target.value)} error={errors.name} />
							<TextField
								label="Code"
								value={input.code}
								placeholder={slugify(input.name) || "e.g. gulf-haulage"}
								onChange={(e) => set("code", e.target.value.toLowerCase())}
								error={errors.code}
								hint="Short unique name; cannot be changed later. Left empty, it is made from the name."
							/>
						</div>
						<div className="sa-grid-2">
							<TextField label="Country" required maxLength={2} value={input.country} onChange={(e) => set("country", e.target.value.toUpperCase())} error={errors.country} hint="Two-letter code, e.g. AE" />
							<SelectField label="Currency" required value={input.currency} options={currencyOptions} onChange={(e) => set("currency", e.target.value)} error={errors.currency} hint="Can be changed only until the first invoice or expense." />
							<SelectField label="Time zone" required value={input.timezone} options={zones.map((z) => ({ value: z, label: z }))} onChange={(e) => set("timezone", e.target.value)} error={errors.timezone} />
						</div>
						<div className="sa-grid-2">
							<TextField label="Tax name" required value={input.tax_label} onChange={(e) => set("tax_label", e.target.value)} error={errors.tax_label} hint="Printed on invoices, e.g. VAT or GST" />
							<TextField label="Tax number label" required value={input.tax_id_label} onChange={(e) => set("tax_id_label", e.target.value)} error={errors.tax_id_label} hint="e.g. TRN, GSTIN" />
							<TextField label="Invoice prefix" required value={input.invoice_prefix} onChange={(e) => set("invoice_prefix", e.target.value.toUpperCase())} error={errors.invoice_prefix} />
						</div>
					</>
				)}
				{step === 1 && (
					<>
						<h2>Contact</h2>
						<div className="sa-grid-2">
							<TextField label="Contact person" value={input.contact_name} onChange={(e) => set("contact_name", e.target.value)} />
							<TextField label="Contact email" type="email" value={input.contact_email} onChange={(e) => set("contact_email", e.target.value)} error={errors.contact_email} />
							<TextField label="Contact phone" value={input.contact_phone} onChange={(e) => set("contact_phone", e.target.value)} />
						</div>
						<TextArea label="Address" rows={2} value={input.address} onChange={(e) => set("address", e.target.value)} />
					</>
				)}
				{step === 2 && (
					<>
						<h2>Modules</h2>
						<p className="muted">The parts of the app this business can use. They can be changed later.</p>
						{catalog.isPending ? (
							<Loading label="Loading modules" />
						) : catalog.isError ? (
							<ErrorState message={errorMessage(catalog.error)} onRetry={() => catalog.refetch()} />
						) : (
							<ModulePicker catalog={catalog.data} selected={modules} onChange={(next) => set("modules", next)} />
						)}
					</>
				)}
				{step === 3 && (
					<>
						<h2>First Business Admin</h2>
						<p className="muted">This person manages the business in the app. A password is generated and shown once.</p>
						<div className="sa-grid-2">
							<TextField label="Name" required value={input.admin.name} onChange={(e) => setAdmin("name", e.target.value)} error={errors.admin_name} />
							<TextField label="Email" type="email" required value={input.admin.email} onChange={(e) => setAdmin("email", e.target.value)} error={errors.admin_email} />
							<TextField label="Phone" value={input.admin.phone} onChange={(e) => setAdmin("phone", e.target.value)} error={errors.admin_phone} hint="10 digits" />
						</div>
					</>
				)}
				{step === 4 && (
					<div className="review">
						<h2>Review</h2>
						<dl>
							<dt>Business</dt>
							<dd>
								{input.name} <span className="muted">({input.code || slugify(input.name)})</span>
							</dd>
							<dt>Locale</dt>
							<dd>
								{input.country} · {input.currency} · {input.timezone}
							</dd>
							<dt>Invoices</dt>
							<dd>
								{input.invoice_prefix}-YYYY-0001 · {input.tax_label} / {input.tax_id_label}
							</dd>
							<dt>Contact</dt>
							<dd>{[input.contact_name, input.contact_email, input.contact_phone].filter(Boolean).join(" · ") || "—"}</dd>
							<dt>Modules</dt>
							<dd>{modules.map((k) => catalog.data?.find((m) => m.key === k)?.name ?? k).join(", ") || "—"}</dd>
							<dt>Business Admin</dt>
							<dd>
								{input.admin.name} · {input.admin.email}
							</dd>
						</dl>
						{create.isError && (
							<div style={{ marginTop: 16 }}>
								<Alert kind="error">{errorMessage(create.error, "Couldn't create the business, nothing was saved")}</Alert>
							</div>
						)}
					</div>
				)}
				</div>
				<div className="actions sa-wizard-foot">
					<Button kind="secondary" disabled={step === 0 || create.isPending} onClick={() => setStep(step - 1)}>
						Back
					</Button>
					{step < STEPS.length - 1 ? (
						<Button onClick={next}>Continue</Button>
					) : (
						<Button onClick={submit} busy={create.isPending}>
							Create business
						</Button>
					)}
				</div>
			</section>
		</>
	)
}
