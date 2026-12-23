import { useEffect, useMemo, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import type { BusinessDetail, ProvisionInput, ProvisionResult } from "../../api/types"
import { useSession } from "../../auth/session"
import { WizardFrame, useWizardSteps, type WizardStepDef } from "../../kit/components/WizardFrame"
import { ReviewRow } from "../../kit/components/ReviewRow"
import { ConsoleModal } from "../../kit/components/ConsoleModal"
import { DemoDaysField } from "../../kit/components/DemoControls"
import { demoDaysProblem } from "../../kit/common/demo"
import { ErrorState, Loading } from "../../ui/Feedback"
import { KitSelectField, TextArea, TextField } from "../../ui/Form"
import { OneTimePassword } from "../../ui/Dialogs"
import { ModulePicker } from "../ModulePicker"
import { LOGO_TYPES, logoProblem } from "./BrandingTab"
import { useLogoUrl } from "../../ui/useLogoUrl"
import { CODE, COUNTRY, EMAIL, PHONE, PREFIX, slugify, timezones } from "../validation"

// The create / edit business wizard, in the kit's WizardFrame like the other CloudHouse consoles: one dialog, numbered
// steps, Cancel · Back · Next / Save pinned. Creating asks for the first staff member too; editing opens on any step.

export type WizardStep = "profile" | "branding" | "modules" | "staff" | "review"
/** What validateStep checks: a step, or the optional contact fields (shown folded inside the Business step). */
export type WizardPart = WizardStep | "contact"

/** A new demo business: its starting period and generated code, both editable in the form. */
export type DemoStart = { days: number; code: string }

// The POS console's steps (Business · Branding · Sections · Administrator · Review), in Transport's words: a Transport
// business has no administrator, only Staff, so the fourth step asks for its first staff member.
const CREATE_STEPS: WizardStepDef<WizardStep>[] = [
	{ id: "profile", label: "Business" },
	{ id: "branding", label: "Branding" },
	// POS's step names (its "Sections" are Transport's modules)
	{ id: "modules", label: "Sections" },
	{ id: "staff", label: "First staff" },
	{ id: "review", label: "Review" },
]
const EDIT_STEPS = CREATE_STEPS.filter((s) => s.id !== "staff")

const EMPTY: ProvisionInput = {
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
	staff: { name: "", email: "", phone: "" },
}

type Errors = Partial<Record<string, string>>

/** The problems on one step, by field. Editing skips the fields kept in Invoice settings. Exported for tests. */
export function validateStep(step: WizardPart, input: ProvisionInput, isCreate = true): Errors {
	const e: Errors = {}
	if (step === "profile") {
		if (!input.name.trim()) e.name = "Business name is mandatory"
		else if (input.name.trim().length > 120) e.name = "Business name can be up to 120 characters"
		if (isCreate && !CODE.test(input.code || slugify(input.name))) e.code = "2 to 40 lower-case letters, numbers or dashes"
		if (!COUNTRY.test(input.country)) e.country = "Two-letter country code, such as AE"
		if (!input.currency) e.currency = "Choose a currency"
		if (!input.timezone) e.timezone = "Choose a time zone"
		if (isCreate) {
			if (!input.tax_label.trim() || input.tax_label.length > 20) e.tax_label = "1 to 20 characters"
			if (!input.tax_id_label.trim() || input.tax_id_label.length > 20) e.tax_id_label = "1 to 20 characters"
			if (!input.invoice_prefix || !PREFIX.test(input.invoice_prefix)) e.invoice_prefix = "Letters and numbers only, up to 10"
		}
	}
	if ((step === "contact" || step === "profile") && input.contact_email && !EMAIL.test(input.contact_email.trim())) e.contact_email = "Enter a valid email"
	if (step === "staff") {
		if (!input.staff.name.trim()) e.staff_name = "Name is mandatory"
		if (!EMAIL.test(input.staff.email.trim())) e.staff_email = "Enter a valid email"
		if (input.staff.phone && !PHONE.test(input.staff.phone.trim())) e.staff_phone = "Exactly 10 digits"
	}
	return e
}

function fromDetail(detail: BusinessDetail): ProvisionInput {
	const b = detail.business
	return {
		...EMPTY,
		name: b.name,
		code: b.code,
		contact_name: b.contact_name,
		contact_email: b.contact_email,
		contact_phone: b.contact_phone,
		address: b.address,
		country: b.country,
		currency: b.currency,
		timezone: b.timezone,
		tax_label: detail.settings.tax_label,
		tax_id_label: detail.settings.tax_id_label,
		invoice_prefix: detail.settings.invoice_prefix,
		modules: detail.modules.filter((m) => m.enabled).map((m) => m.key),
	}
}

export function BusinessWizard({
	detail,
	openAt = "profile",
	onClose,
	onOpenBusiness,
	onSaved,
	demo,
}: {
	/** The business to edit; null creates one. */
	detail: BusinessDetail | null
	openAt?: WizardStep
	onClose: () => void
	onOpenBusiness: (id: number) => void
	onSaved?: (message: string) => void
	/** Creates a demo business (POS's "+ New demo"). */
	demo?: DemoStart
}) {
	const isCreate = detail === null
	const steps = isCreate ? CREATE_STEPS : EDIT_STEPS
	const wizard = useWizardSteps(steps, openAt)
	const queryClient = useQueryClient()
	const { currencies, features } = useSession()
	// POS picks the plan in the wizard's first step; here only while creating, with billing on (a later change is
	// "Change plan", which asks for a reason).
	const offerPlan = isCreate && features.billing
	const plans = useQuery({ queryKey: ["plans"], queryFn: platformApi.plans, enabled: offerPlan })
	const [planChoice, setPlanChoice] = useState("")
	const activePlans = (plans.data ?? []).filter((p) => p.is_active)
	const chosenPlan = activePlans.find((p) => String(p.id) === planChoice)
	const planLabel = (p: { name: string; currency: string; price: number; cycle: string }) => `${p.name} · ${p.currency} ${p.price.toFixed(2)} / ${p.cycle === "yearly" ? "year" : "month"}`
	const [input, setInput] = useState<ProvisionInput>(() => (detail ? fromDetail(detail) : demo ? { ...EMPTY, code: demo.code } : EMPTY))
	const isDemo = isCreate && !!demo
	const [demoDays, setDemoDays] = useState(() => String(demo?.days ?? ""))
	const [errors, setErrors] = useState<Errors>({})
	const [saving, setSaving] = useState(false)
	const [result, setResult] = useState<ProvisionResult | null>(null)
	// Branding: a logo picked here is uploaded with the save (after the business exists, when creating).
	const [logoFile, setLogoFile] = useState<File | null>(null)
	const [logoError, setLogoError] = useState("")
	const [logoNote, setLogoNote] = useState("")
	const currentLogo = useLogoUrl(detail?.business.id ?? 0, detail?.business.logo_updated_at)
	const [logoPreview, setLogoPreview] = useState<string | null>(null)
	useEffect(() => {
		if (!logoFile || typeof URL.createObjectURL !== "function") {
			setLogoPreview(null)
			return
		}
		const url = URL.createObjectURL(logoFile)
		setLogoPreview(url)
		return () => URL.revokeObjectURL(url)
	}, [logoFile])
	const catalog = useQuery({ queryKey: ["module-catalog"], queryFn: platformApi.moduleCatalog })
	const zones = useMemo(() => timezones().map((z) => ({ value: z, label: z })), [])
	const currencyOptions = (currencies.length ? currencies : [{ code: "AED", name: "UAE Dirham" }]).map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` }))

	const set = <K extends keyof ProvisionInput>(key: K, value: ProvisionInput[K]) => setInput((prev) => ({ ...prev, [key]: value }))
	const setStaff = (key: keyof ProvisionInput["staff"], value: string) => setInput((prev) => ({ ...prev, staff: { ...prev.staff, [key]: value } }))
	const modules = input.modules.length ? input.modules : (catalog.data ?? []).filter((m) => m.enabled || m.core).map((m) => m.key)
	const moduleName = (key: string) => catalog.data?.find((m) => m.key === key)?.name ?? key

	// Each field shows its own problem; the frame's one message under the step only points at them.
	const problem = (id: WizardStep) => {
		const found = validateStep(id, input, isCreate)
		if (id === "profile" && isDemo && demoDaysProblem(demoDays)) found.demo_days = demoDaysProblem(demoDays)
		setErrors(found)
		return Object.keys(found).length ? "Check the fields marked in red." : null
	}

	// What an edit would change, so Save stays off until something did (as in the POS console's wizard).
	const profileFor = () => ({ name: input.name.trim(), contact_name: input.contact_name, contact_email: input.contact_email.trim(), contact_phone: input.contact_phone, address: input.address, country: input.country })
	const changes = (() => {
		if (!detail) return { profile: true, locale: true, modules: true, logo: !!logoFile }
		const b = detail.business
		const p = profileFor()
		const before = detail.modules.filter((m) => m.enabled).map((m) => m.key)
		return {
			profile: p.name !== b.name || p.contact_name !== b.contact_name || p.contact_email !== b.contact_email || p.contact_phone !== b.contact_phone || p.address !== b.address || p.country !== b.country,
			locale: input.currency !== b.currency || input.timezone !== b.timezone,
			modules: !!catalog.data && (modules.length !== before.length || modules.some((k) => !before.includes(k))),
			logo: !!logoFile,
		}
	})()
	const nothingToSave = !isCreate && !changes.profile && !changes.locale && !changes.modules && !changes.logo

	const refresh = (id: number) => {
		for (const key of [["businesses"], ["business", id], ["dashboard"], ["audit"], ["settings", id], ["modules", id]]) queryClient.invalidateQueries({ queryKey: key })
	}

	async function submit() {
		if (!wizard.checkAll(problem)) return
		setSaving(true)
		wizard.setError(null)
		try {
			if (isCreate) {
				const created = await platformApi.createBusiness({ ...input, code: input.code || slugify(input.name), modules, ...(isDemo ? { demo_days: Number(demoDays) } : {}), ...(chosenPlan ? { plan_id: chosenPlan.id } : {}) })
				// the business exists now: a failed logo upload does not undo it, it is only reported
				if (logoFile) {
					try {
						await platformApi.uploadLogo(created.business.id, logoFile)
					} catch (err) {
						setLogoNote(`The logo was not saved (${errorMessage(err)}). Add it from the business's Logo.`)
					}
				}
				refresh(created.business.id)
				setResult(created)
				return
			}
			const id = detail.business.id
			if (changes.profile) await platformApi.updateBusiness(id, profileFor())
			if (changes.locale) await platformApi.updateLocale(id, { currency: input.currency, timezone: input.timezone })
			if (changes.modules) await platformApi.updateModules(id, modules)
			if (logoFile) {
				await platformApi.uploadLogo(id, logoFile)
				queryClient.invalidateQueries({ queryKey: ["logo", id] })
			}
			refresh(id)
			onSaved?.("Business details saved")
			onClose()
		} catch (err) {
			wizard.setError(errorMessage(err, isCreate ? "Couldn't create the business, nothing was saved" : "Couldn't save the changes"))
		} finally {
			setSaving(false)
		}
	}

	if (result) {
		return (
			<ConsoleModal
				title={`${result.business.name} is ready`}
				onClose={onClose}
				foot={
					<>
						<span className="sa-foot-spacer" />
						<button type="button" className="sa-btn" onClick={onClose}>
							Close
						</button>
						<button type="button" className="sa-btn primary" onClick={() => onOpenBusiness(result.business.id)}>
							Open the business
						</button>
					</>
				}
			>
				<div className="sa-modal-body">
					<p className="sa-modal-note">
						The {isDemo ? "demo business" : "business"}, its settings, expense categories, modules and first staff member were created.
						{isDemo && ` Its users can sign in for ${demoDays} day${demoDays === "1" ? "" : "s"}; extend it or convert it to production from the Demo tab.`}
					</p>
					{logoNote && <p className="sa-modal-note danger">{logoNote}</p>}
					<OneTimePassword email={result.staff.email} password={result.password} />
				</div>
			</ConsoleModal>
		)
	}

	const step = wizard.step.id
	// Amounts already recorded are in the old currency, so it is fixed once the first invoice or expense exists.
	const currencyLocked = !!detail && (detail.stats.invoices > 0 || detail.stats.expenses > 0)
	return (
		<WizardFrame
			title={isDemo ? "New demo" : isCreate ? "New business" : `Edit — ${detail.business.name}`}
			steps={steps}
			stepIdx={wizard.stepIdx}
			seen={wizard.seen}
			isCreate={isCreate}
			onGoTo={(i) => {
				setErrors({})
				wizard.goTo(i)
			}}
			onClose={onClose}
			onNext={() => wizard.next(problem)}
			onSubmit={() => void submit()}
			error={wizard.error}
			submitting={saving}
			submitLabel={isDemo ? "Create demo" : isCreate ? "Create business" : "Save changes"}
			submitDisabled={nothingToSave}
			holdCloseWhileSaving
		>
			{step === "profile" && (
				<>
					<p className="sa-modal-note">{isCreate ? "Everything is created together; if anything fails, nothing is saved." : "The code cannot be changed. The currency can be changed only until the first invoice or expense."}</p>
					<div className="sa-grid-2">
						<TextField label="Business name" required value={input.name} onChange={(e) => set("name", e.target.value)} error={errors.name} />
						<TextField
							label="Code"
							value={input.code}
							disabled={!isCreate}
							placeholder={slugify(input.name) || "e.g. gulf-haulage"}
							onChange={(e) => set("code", e.target.value.toLowerCase())}
							error={errors.code}
							hint={isCreate ? "Short unique name; cannot be changed later. Left empty, it is made from the name." : undefined}
						/>
						<TextField label="Country" required maxLength={2} value={input.country} onChange={(e) => set("country", e.target.value.toUpperCase())} error={errors.country} hint="Two-letter code, e.g. AE" />
						<KitSelectField
							label="Currency"
							required
							value={input.currency}
							options={currencyOptions}
							onChange={(v) => set("currency", v)}
							error={errors.currency}
							disabled={currencyLocked}
							hint={currencyLocked ? "Locked: this business already has invoices or expenses." : undefined}
						/>
						<KitSelectField label="Time zone" required value={input.timezone} options={zones} onChange={(v) => set("timezone", v)} error={errors.timezone} searchable />
					</div>
					{offerPlan && (
						<KitSelectField
							label="Plan"
							value={planChoice}
							options={[{ value: "", label: "No plan · Not billed" }, ...activePlans.map((p) => ({ value: String(p.id), label: planLabel(p) }))]}
							onChange={setPlanChoice}
							hint={chosenPlan ? (chosenPlan.trial_days > 0 ? `Starts with a ${chosenPlan.trial_days}-day trial.` : "Billed from today.") : "What the business pays. It can be changed later from Change plan."}
						/>
					)}
					{isDemo && <DemoDaysField value={demoDays} onChange={setDemoDays} {...(errors.demo_days ? { error: errors.demo_days } : {})} />}
					<details className="sa-advanced" open={Boolean(input.contact_name || input.contact_email || input.contact_phone || input.address || errors.contact_email)}>
						<summary>Owner contact and address (optional)</summary>
						<div className="sa-grid-2">
							<TextField label="Contact person" value={input.contact_name} onChange={(e) => set("contact_name", e.target.value)} />
							<TextField label="Contact email" type="email" value={input.contact_email} onChange={(e) => set("contact_email", e.target.value)} error={errors.contact_email} />
							<TextField label="Contact phone" value={input.contact_phone} onChange={(e) => set("contact_phone", e.target.value)} />
						</div>
						<TextArea label="Address" rows={2} value={input.address} onChange={(e) => set("address", e.target.value)} />
					</details>
					{isCreate && (
						<div className="sa-grid-2" style={{ marginTop: 12 }}>
							<TextField label="Tax name" required value={input.tax_label} onChange={(e) => set("tax_label", e.target.value)} error={errors.tax_label} hint="Printed on invoices, e.g. VAT or GST" />
							<TextField label="Tax number label" required value={input.tax_id_label} onChange={(e) => set("tax_id_label", e.target.value)} error={errors.tax_id_label} hint="e.g. TRN, GSTIN" />
							<TextField label="Invoice prefix" required value={input.invoice_prefix} onChange={(e) => set("invoice_prefix", e.target.value.toUpperCase())} error={errors.invoice_prefix} />
						</div>
					)}
				</>
			)}
			{step === "branding" && (
				<>
					<p className="sa-modal-note">The logo printed at the top of this business's invoices (optional). PNG, JPEG or WEBP, up to 1 MB; a wide logo on a white background prints best.</p>
					<div className="logo-preview" style={{ marginBottom: 14 }}>
						{logoPreview ?? currentLogo ? <img src={(logoPreview ?? currentLogo) as string} alt="Logo preview" /> : <span className="sa-hint">No logo</span>}
					</div>
					<div className={logoError ? "sa-field has-err" : "sa-field"}>
						<label htmlFor="wz-logo">{currentLogo ? "Replace the logo" : "Choose a logo"}</label>
						<input
							id="wz-logo"
							type="file"
							accept={LOGO_TYPES.join(",")}
							onChange={(e) => {
								const chosen = e.target.files?.[0] ?? null
								const found = chosen ? logoProblem(chosen) : ""
								setLogoError(found)
								setLogoFile(found ? null : chosen)
							}}
						/>
						{logoError && <span className="sa-error">{logoError}</span>}
					</div>
					{logoFile && (
						<button type="button" className="sa-link-btn" onClick={() => setLogoFile(null)}>
							Don't use this file
						</button>
					)}
				</>
			)}
			{step === "modules" && (
				<div className="sa-field">
					<label>Modules</label>
					<span className="sa-hint" style={{ marginBottom: 6 }}>
						The parts of the app this business can use. A module left unticked is hidden from the business and refused by the server; its data is never deleted.
					</span>
					{catalog.isPending ? (
						<Loading label="Loading modules" />
					) : catalog.isError ? (
						<ErrorState message={errorMessage(catalog.error)} onRetry={() => catalog.refetch()} />
					) : (
						<ModulePicker catalog={catalog.data} selected={modules} onChange={(next) => set("modules", next)} />
					)}
				</div>
			)}
			{step === "staff" && (
				<>
					<p className="sa-modal-note">
						The business's first staff member. Staff can do everything in the app, adding more staff included. A password is generated and shown once.
					</p>
					<div className="sa-grid-2">
						<TextField label="Name" required value={input.staff.name} onChange={(e) => setStaff("name", e.target.value)} error={errors.staff_name} />
						<TextField label="Email" type="email" required value={input.staff.email} onChange={(e) => setStaff("email", e.target.value)} error={errors.staff_email} />
						<TextField label="Phone" value={input.staff.phone} onChange={(e) => setStaff("phone", e.target.value)} error={errors.staff_phone} hint="10 digits" />
					</div>
				</>
			)}
			{step === "review" && (
				<dl className="sa-review">
					<ReviewRow label="Business" value={`${input.name} (${input.code || slugify(input.name)})`} />
					{isDemo && <ReviewRow label="Demo period" value={`${demoDays} day${demoDays === "1" ? "" : "s"}, then its users are blocked until it is extended or converted`} />}
					<ReviewRow label="Locale" value={`${input.country} · ${input.currency} · ${input.timezone}`} />
					{isCreate && <ReviewRow label="Invoices" value={`${input.invoice_prefix}-YYYY-0001 · ${input.tax_label} / ${input.tax_id_label}`} />}
					<ReviewRow label="Contact" value={[input.contact_name, input.contact_email, input.contact_phone].filter(Boolean).join(" · ")} />
					<ReviewRow label="Address" value={input.address} />
					<ReviewRow label="Logo" value={logoFile ? logoFile.name : detail?.business.logo_updated_at ? "Keep the current logo" : "None"} />
					{offerPlan && <ReviewRow label="Plan" value={chosenPlan ? planLabel(chosenPlan) : "No plan · Not billed"} />}
					<ReviewRow label="Modules" value={modules.map(moduleName).join(", ")} />
					{isCreate && <ReviewRow label="First staff member" value={`${input.staff.name} · ${input.staff.email}`} />}
				</dl>
			)}
		</WizardFrame>
	)
}
