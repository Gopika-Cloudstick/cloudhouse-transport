import { useMemo, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage, withAuditReason } from "../../api/client"
import { APP_TYPE_LABEL, type AppType, type BusinessDetail, type ProvisionInput, type ProvisionResult } from "../../api/types"
import { useSession } from "../../auth/session"
import { WizardFrame, useWizardSteps, type WizardStepDef } from "../../kit/components/WizardFrame"
import { ReviewRow } from "../../kit/components/ReviewRow"
import { ReasonField } from "../../kit/components/ReasonField"
import { ConsoleModal } from "../../kit/components/ConsoleModal"
import { DemoDaysField } from "../../kit/components/DemoControls"
import { demoDaysProblem } from "../../kit/common/demo"
import { ErrorState, Loading } from "../../ui/Feedback"
import { KitSelectField, TextArea, TextField } from "../../ui/Form"
import { OneTimePassword } from "../../ui/Dialogs"
import { ModulePicker } from "../ModulePicker"
import BrandingStep, { type BrandingDraft } from "../../kit/components/BrandingStep"
import { matchingPreset, LAYOUT_PRESETS, serializeHeaderLayout } from "../../kit/common/headerLayout"
import { resolveBrandColors } from "../../kit/common/appTheme"
import { TRANSPORT_BRANDING_PREVIEW, TRANSPORT_FONTS, brandFromDraft, defaultColours, draftFromBrand } from "../../brand/branding"
import { logoProblem } from "./BrandingTab"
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
	app_type: "mobile",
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
		app_type: b.app_type ?? "mobile",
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
	const { currencies } = useSession()
	const [input, setInput] = useState<ProvisionInput>(() => (detail ? fromDetail(detail) : demo ? { ...EMPTY, code: demo.code } : EMPTY))
	const isDemo = isCreate && !!demo
	const [demoDays, setDemoDays] = useState(() => String(demo?.days ?? ""))
	const [errors, setErrors] = useState<Errors>({})
	const [saving, setSaving] = useState(false)
	const [result, setResult] = useState<ProvisionResult | null>(null)
	// Branding, in the kit's BrandingStep as POS has it: the look (colours, logo presentation, header, type) is the
	// business's brand; a logo picked here is uploaded with the save (after the business exists, when creating).
	const initialDraft = useMemo(() => draftFromBrand(detail?.business.brand), [detail])
	const [draft, setDraft] = useState<BrandingDraft>(initialDraft)
	const [logoNote, setLogoNote] = useState("")
	// POS's "Reason (optional)" on the Review step: recorded on every audit row of the save
	const [reason, setReason] = useState("")
	const currentLogo = useLogoUrl(detail?.business.id ?? 0, detail?.business.logo_updated_at)
	// An edit whose header was never arranged keeps the classic one until it is (as POS's classicHeader).
	const classicHeader = !isCreate && !detail.business.brand?.header_layout && JSON.stringify(draft.layout) === JSON.stringify(initialDraft.layout)
	const brandToSave = () => brandFromDraft(draft, classicHeader ? "" : serializeHeaderLayout(draft.layout))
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
		if (id === "profile" && draft.shortName.trim().length > 30) found.short_name = "Up to 30 characters"
		if (id === "profile" && (draft.tagline.trim().length > 80 || draft.tagline.trim().split("\n").length > 2)) found.tagline = "Up to 80 characters on at most two lines"
		// the kit's picker takes PNG, JPEG or WEBP; the size is checked here (the server checks both again)
		if (id === "branding" && draft.logoFile) {
			const logo = logoProblem(draft.logoFile)
			if (logo) {
				setErrors({})
				return `${logo}: choose another file or remove it.`
			}
		}
		setErrors(found)
		if (Object.keys(found).length) {
			// the first field marked in red may be scrolled out of sight: bring it into view and put the cursor in it
			requestAnimationFrame(() => {
				const field = document.querySelector<HTMLElement>(".sa-modal .sa-field.has-err")
				field?.scrollIntoView?.({ block: "center", behavior: "smooth" })
				field?.querySelector<HTMLElement>("input, textarea, button")?.focus({ preventScroll: true })
			})
			return "Check the fields marked in red."
		}
		return null
	}

	// What an edit would change, so Save stays off until something did (as in the POS console's wizard).
	const profileFor = () => ({ name: input.name.trim(), contact_name: input.contact_name, contact_email: input.contact_email.trim(), contact_phone: input.contact_phone, address: input.address, country: input.country, app_type: input.app_type })
	const changes = (() => {
		const logo = draft.logoFile !== null || draft.removeLogo
		const looks = (d: BrandingDraft) => JSON.stringify({ ...d, logoFile: null, logoPreview: null, removeLogo: false })
		if (!detail) return { profile: true, locale: true, modules: true, logo, brand: true }
		const b = detail.business
		const p = profileFor()
		const before = detail.modules.filter((m) => m.enabled).map((m) => m.key)
		return {
			profile: p.name !== b.name || p.contact_name !== b.contact_name || p.contact_email !== b.contact_email || p.contact_phone !== b.contact_phone || p.address !== b.address || p.country !== b.country || p.app_type !== (b.app_type ?? "mobile"),
			locale: input.currency !== b.currency || input.timezone !== b.timezone,
			modules: !!catalog.data && (modules.length !== before.length || modules.some((k) => !before.includes(k))),
			logo,
			brand: looks(draft) !== looks(initialDraft),
		}
	})()
	const nothingToSave = !isCreate && !changes.profile && !changes.locale && !changes.modules && !changes.logo && !changes.brand

	const refresh = (id: number) => {
		for (const key of [["businesses"], ["business", id], ["dashboard"], ["audit"], ["settings", id], ["modules", id]]) queryClient.invalidateQueries({ queryKey: key })
	}

	async function submit() {
		if (!wizard.checkAll(problem)) return
		setSaving(true)
		wizard.setError(null)
		try {
			await withAuditReason(reason, save)
		} catch (err) {
			wizard.setError(errorMessage(err, isCreate ? "Couldn't create the business, nothing was saved" : "Couldn't save the changes"))
		} finally {
			setSaving(false)
		}
	}

	// Every change of one save; the optional reason is recorded on each of their audit rows.
	async function save() {
		if (isCreate) {
			const created = await platformApi.createBusiness({
				...input,
				code: input.code || slugify(input.name),
				modules,
				brand: brandToSave(),
				...(isDemo ? { demo_days: Number(demoDays) } : {}),
			})
			// the business exists now: a failed logo upload does not undo it, it is only reported
			if (draft.logoFile) {
				try {
					await platformApi.uploadLogo(created.business.id, draft.logoFile)
				} catch (err) {
					setLogoNote(`The logo was not saved (${errorMessage(err)}). Add it from the business's Brand colours › Change.`)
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
		if (changes.brand) await platformApi.saveBrand(id, brandToSave())
		if (draft.logoFile) await platformApi.uploadLogo(id, draft.logoFile)
		else if (draft.removeLogo) await platformApi.removeLogo(id)
		if (changes.logo) queryClient.invalidateQueries({ queryKey: ["logo", id] })
		refresh(id)
		onSaved?.("Business details saved")
		onClose()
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
	const timeZoneField = <KitSelectField label="Time zone" required value={input.timezone} options={zones} onChange={(v) => set("timezone", v)} error={errors.timezone} searchable />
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
			edgeToEdge={step === "branding"}
		>
			{step === "profile" && (
				<>
					<p className="sa-modal-note">{isCreate ? "Everything is created together; if anything fails, nothing is saved." : "The code cannot be changed. The currency can be changed only until the first invoice or expense."}</p>
					{/* Two fields to a row, as in POS's first step; the folded owner contact comes last */}
					<div className="sa-grid-2">
						<TextField label="Business name" required value={input.name} onChange={(e) => set("name", e.target.value)} error={errors.name} hint="Shown in the app, on invoices and in this console." />
						<TextField
							label="Code"
							value={input.code}
							disabled={!isCreate}
							placeholder={slugify(input.name) || "e.g. gulf-haulage"}
							onChange={(e) => set("code", e.target.value.toLowerCase())}
							error={errors.code}
							hint={isCreate ? "Short unique name; cannot be changed later. Left empty, it is made from the name." : undefined}
						/>
					</div>
					<div className="sa-grid-2">
						<TextField
							label="Short name (optional)"
							value={draft.shortName}
							placeholder={input.name || "e.g. GULF HAUL"}
							onChange={(e) => setDraft({ ...draft, shortName: e.target.value })}
							error={errors.short_name}
							hint="Shown where the full name doesn't fit (the app's top bar, the invoice letterhead)."
						/>
						<TextArea
							label="Subtitle (optional)"
							rows={2}
							value={draft.tagline}
							placeholder="Transport & logistics"
							onChange={(e) => setDraft({ ...draft, tagline: e.target.value })}
							error={errors.tagline}
							hint="The small line under the name in the letterhead. Press Return to split it over two lines."
						/>
					</div>
					<div className="sa-grid-2">
						<TextField label="Country" required maxLength={2} value={input.country} onChange={(e) => set("country", e.target.value.toUpperCase())} error={errors.country} hint="Two-letter code, e.g. AE" />
						<KitSelectField
							label="Works on"
							required
							value={input.app_type}
							options={[
								{ value: "mobile", label: "Mobile app" },
								{ value: "web", label: "Website" },
							]}
							onChange={(v) => set("app_type", v as AppType)}
							hint="Decides what Login as does: a website business is signed in on its website; a mobile business is shown in the real app."
						/>
						{isCreate && timeZoneField}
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
						{isCreate && (
							<>
								<TextField
									label="Invoice prefix"
									required
									value={input.invoice_prefix}
									onChange={(e) => set("invoice_prefix", e.target.value.toUpperCase())}
									error={errors.invoice_prefix}
									hint={`Numbers invoices as ${input.invoice_prefix || "INV"}-YYYY-0001`}
								/>
								<TextField label="Tax name" required value={input.tax_label} onChange={(e) => set("tax_label", e.target.value)} error={errors.tax_label} hint="Printed on invoices, e.g. VAT or GST" />
								<TextField label="Tax number label" required value={input.tax_id_label} onChange={(e) => set("tax_id_label", e.target.value)} error={errors.tax_id_label} hint="e.g. TRN, GSTIN" />
							</>
						)}
						{/* editing has no invoice fields here (they are in Invoice & tax): Country and Currency pair up, Time zone takes the row */}
						{!isCreate && <div style={{ gridColumn: "1 / -1" }}>{timeZoneField}</div>}
					</div>
					{isDemo && <DemoDaysField value={demoDays} onChange={setDemoDays} {...(errors.demo_days ? { error: errors.demo_days } : {})} />}
					<details className="sa-advanced" open={Boolean(input.contact_name || input.contact_email || input.contact_phone || input.address || errors.contact_email)}>
						<summary>Owner contact and address (optional)</summary>
						{/* Contact person and phone side by side, as in POS; the email and the address take full rows */}
						<div className="sa-grid-2">
							<TextField label="Contact person" value={input.contact_name} onChange={(e) => set("contact_name", e.target.value)} />
							<TextField label="Contact phone" value={input.contact_phone} onChange={(e) => set("contact_phone", e.target.value)} />
						</div>
						<TextField label="Contact email" type="email" value={input.contact_email} onChange={(e) => set("contact_email", e.target.value)} error={errors.contact_email} />
						<TextArea label="Address" rows={2} value={input.address} onChange={(e) => set("address", e.target.value)} />
					</details>
				</>
			)}
			{step === "branding" && (
				<BrandingStep
					draft={draft}
					onChange={(next) => {
						// a logo problem shown under the step is about the file that was there: a new pick or a removal clears it
						if (next.logoFile !== draft.logoFile || next.removeLogo !== draft.removeLogo) wizard.setError(null)
						setDraft(next)
					}}
					savedLogoUrl={currentLogo ?? ""}
					businessName={input.name}
					code={input.code || slugify(input.name)}
					classic={classicHeader}
					isCreate={isCreate}
					preview={TRANSPORT_BRANDING_PREVIEW}
				/>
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
					{/* the same arrangement as the owner contact: name and phone side by side, the email (the login) on its own row */}
					<div className="sa-grid-2">
						<TextField label="Name" required value={input.staff.name} onChange={(e) => setStaff("name", e.target.value)} error={errors.staff_name} />
						<TextField label="Phone" value={input.staff.phone} onChange={(e) => setStaff("phone", e.target.value)} error={errors.staff_phone} hint="10 digits" />
					</div>
					<TextField label="Email" type="email" required value={input.staff.email} onChange={(e) => setStaff("email", e.target.value)} error={errors.staff_email} hint="Their sign-in for the app." />
				</>
			)}
			{step === "review" && (
				<>
					<p className="sa-modal-note">
						{isCreate
							? "Creating the business also creates its settings, expense categories, modules and first staff login, all in one go."
							: nothingToSave
								? "Nothing has been changed yet. Go back to a step to make an edit."
								: "Only the marked rows will be written. Each is a separately audited action."}
					</p>
					<dl className="sa-review">
						<ReviewRow label="Business" value={`${input.name} (${input.code || slugify(input.name)})`} />
						{isDemo && <ReviewRow label="Demo period" value={`${demoDays} day${demoDays === "1" ? "" : "s"}, then its users are blocked until it is extended or converted`} />}
						<ReviewRow label="Works on" value={APP_TYPE_LABEL[input.app_type]} />
						<ReviewRow label="Locale" value={`${input.country} · ${input.currency} · ${input.timezone}`} />
						{isCreate && <ReviewRow label="Invoices" value={`${input.invoice_prefix}-YYYY-0001 · ${input.tax_label} / ${input.tax_id_label}`} />}
						<ReviewRow label="Contact" value={[input.contact_name, input.contact_email, input.contact_phone].filter(Boolean).join(" · ")} />
						<ReviewRow label="Address" value={input.address} />
						<ReviewRow label="Short name" value={draft.shortName || "(falls back to business name)"} changed={!isCreate && changes.brand} />
						{(() => {
							const rc = resolveBrandColors({ primary: draft.color, secondary: draft.secondaryColor, navText: draft.navTextColor, onBrandText: draft.onBrandTextColor })
							const own = defaultColours(draft)
							return (
								<>
									<ReviewRow label="Primary colour" value={own ? "app default" : draft.color} swatch={rc.brand} changed={!isCreate && changes.brand} />
									<ReviewRow label="Secondary colour" value={draft.secondaryColor || "automatic"} swatch={rc.nav} changed={!isCreate && changes.brand} />
									<ReviewRow label="Text on primary" value={draft.onBrandTextColor || "automatic"} swatch={rc.onBrand} changed={!isCreate && changes.brand} />
									<ReviewRow label="Sidebar text" value={draft.navTextColor || "automatic"} swatch={rc.navFg} changed={!isCreate && changes.brand} />
									<ReviewRow label="Letters avatar" value={draft.logoAvatar ? "on" : "off"} changed={!isCreate && changes.brand} />
								</>
							)
						})()}
						<ReviewRow
							label="Letterhead"
							value={`${LAYOUT_PRESETS.find((p) => p.id === matchingPreset(draft.layout.tree))?.label ?? "custom"} · ${draft.layout.logoShape} logo`}
							changed={!isCreate && changes.brand}
						/>
						<ReviewRow label="Font" value={`${draft.fontFamily in TRANSPORT_FONTS ? draft.fontFamily : "arimo"} · ${draft.fontScale}`} changed={!isCreate && changes.brand} />
						<ReviewRow label="Logo" value={draft.logoFile ? draft.logoFile.name : draft.removeLogo ? "removed" : detail?.business.logo_updated_at ? "already set" : ""} changed={!isCreate && changes.logo} />
						<ReviewRow label="Modules" value={modules.map(moduleName).join(", ")} />
						{isCreate && <ReviewRow label="First staff member" value={`${input.staff.name} · ${input.staff.email}`} />}
					</dl>
					<div style={{ marginTop: 14 }}>
						<ReasonField value={reason} onChange={setReason} required={false} />
					</div>
				</>
			)}
		</WizardFrame>
	)
}
