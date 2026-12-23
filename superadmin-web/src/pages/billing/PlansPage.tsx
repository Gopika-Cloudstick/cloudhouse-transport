import { useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import { toast } from "../../ui/toast"
import type { Plan, PlanInput } from "../../api/types"
import { useSession } from "../../auth/session"
import { Alert, EmptyState, ErrorState, Loading } from "../../ui/Feedback"
import { GrantChips } from "../../kit/components/GrantChips"
import { KitSelectField, TextArea, TextField } from "../../ui/Form"
import { ConfirmWithReason, Modal } from "../../ui/Dialogs"
import { ModulePicker } from "../ModulePicker"

export const MONEY = /^\d{1,10}(\.\d{1,2})?$/

/** Problems with a plan form; empty when it can be saved. The server checks the same again. */
export function planProblems(input: PlanInput): Partial<Record<keyof PlanInput, string>> {
	const problems: Partial<Record<keyof PlanInput, string>> = {}
	const name = input.name.trim()
	if (name.length < 2 || name.length > 80) problems.name = "Give the plan a name (2 to 80 characters)"
	if (!MONEY.test(input.price.trim())) problems.price = "Enter a price, for example 199 or 199.50"
	if (!Number.isInteger(input.trial_days) || input.trial_days < 0 || input.trial_days > 365) problems.trial_days = "0 to 365 days"
	if (!Number.isInteger(input.grace_days) || input.grace_days < 0 || input.grace_days > 90) problems.grace_days = "0 to 90 days"
	if (input.max_staff !== null && (!Number.isInteger(input.max_staff) || input.max_staff < 1)) problems.max_staff = "At least 1, or leave empty for no limit"
	return problems
}

export function cycleLabel(cycle: string): string {
	return cycle === "yearly" ? "year" : "month"
}

/** Plans of the optional billing pack, laid out as the POS console's Plans page: search and "+ New plan" on the toolbar,
 * then one table of every plan with its price, user limit, trial, modules and status, and the row's own actions. */
export function PlansPage() {
	const { features } = useSession()
	const queryClient = useQueryClient()
	const plans = useQuery({ queryKey: ["plans"], queryFn: platformApi.plans, enabled: features.billing })
	const catalog = useQuery({ queryKey: ["module-catalog"], queryFn: platformApi.moduleCatalog, enabled: features.billing })
	const [query, setQuery] = useState("")
	const [editing, setEditing] = useState<Plan | "new" | null>(null)
	const [duplicating, setDuplicating] = useState<Plan | null>(null)
	const [deleting, setDeleting] = useState<Plan | null>(null)
	const [switching, setSwitching] = useState<number | null>(null)
	if (!features.billing) {
		return <EmptyState title="Billing is turned off">The API runs without the billing pack (SAAS_BILLING_ENABLED is not true), so no business is limited by a plan.</EmptyState>
	}

	const moduleName = (key: string) => catalog.data?.find((m) => m.key === key)?.name ?? key
	const isCore = (key: string) => catalog.data?.find((m) => m.key === key)?.core ?? false
	const rows = (plans.data ?? []).filter((plan) => matches(query, plan.name, plan.description, plan.currency, plan.cycle))

	// Archive or restore a plan (POS's row action): the same save as the editor, with only the status changed.
	const setOffered = async (plan: Plan, offered: boolean) => {
		setSwitching(plan.id)
		try {
			await platformApi.updatePlan(plan.id, toInput(plan, { is_active: offered }))
			await queryClient.invalidateQueries({ queryKey: ["plans"] })
			toast.success(offered ? `Plan ${plan.name} restored` : `Plan ${plan.name} archived: businesses on it keep it, new ones cannot be given it`)
		} catch (err) {
			toast.error(errorMessage(err))
		} finally {
			setSwitching(null)
		}
	}

	return (
		<>
			<div className="sa-toolbar">
				<input
					className="sa-search"
					placeholder="Search plans…"
					title="Searches: name, description, currency, cycle"
					aria-label="Search plans"
					value={query}
					onChange={(event) => setQuery(event.target.value)}
				/>
				<button type="button" className="sa-btn primary" onClick={() => setEditing("new")}>
					+ New plan
				</button>
			</div>
			{plans.isPending ? (
				<Loading label="Loading plans" />
			) : plans.isError ? (
				<ErrorState message={errorMessage(plans.error)} onRetry={() => plans.refetch()} />
			) : (
				<div className="sa-table-wrap">
					<table className="sa-table">
						<thead>
							<tr>
								<th>Plan</th>
								<th>Price</th>
								<th>Users</th>
								<th>Trial / grace</th>
								<th>Modules</th>
								<th>Businesses</th>
								<th>Status</th>
								<th></th>
							</tr>
						</thead>
						<tbody>
							{rows.map((plan) => (
								<tr key={plan.id} style={{ opacity: plan.is_active ? undefined : 0.6 }}>
									<td>
										<span className="sa-biz-name">{plan.name}</span>
										{plan.description && <span className="sa-biz-sub">{plan.description}</span>}
									</td>
									<td>
										{plan.currency} {plan.price.toFixed(2)} / {cycleLabel(plan.cycle)}
									</td>
									<td>{plan.max_staff ?? "No limit"}</td>
									<td>
										{plan.trial_days} / {plan.grace_days} days
									</td>
									<td>
										<GrantChips values={plan.modules.filter((key) => !isCore(key))} label={moduleName} emptyLabel="Core only" />
									</td>
									<td>{plan.businesses ?? 0}</td>
									<td>
										<span className={`sa-chip ${plan.is_active ? "active" : "off"}`}>{plan.is_active ? "Active" : "Archived"}</span>
									</td>
									<td className="sa-actions">
										<button type="button" className="sa-btn" onClick={() => setEditing(plan)}>
											Edit
										</button>{" "}
										<button type="button" className="sa-btn" onClick={() => setDuplicating(plan)}>
											Duplicate
										</button>{" "}
										<button type="button" className="sa-btn" disabled={switching === plan.id} onClick={() => void setOffered(plan, !plan.is_active)}>
											{plan.is_active ? "Archive" : "Restore"}
										</button>
										{(plan.businesses ?? 0) === 0 && (
											<>
												{" "}
												<button type="button" className="sa-btn danger" onClick={() => setDeleting(plan)}>
													Delete
												</button>
											</>
										)}
									</td>
								</tr>
							))}
							{rows.length === 0 && (
								<tr>
									<td colSpan={8} className="sa-empty">
										{query ? "No plan matches." : "No plans yet. Create one, then assign it to businesses from their Current plan."}
									</td>
								</tr>
							)}
						</tbody>
					</table>
				</div>
			)}
			{editing && (
				<PlanForm
					plan={editing === "new" ? null : editing}
					onClose={() => setEditing(null)}
					onSaved={(name) => {
						setEditing(null)
						toast.success(`Plan ${name} saved`)
					}}
				/>
			)}
			{deleting && (
				<ConfirmWithReason
					title={`Delete plan — ${deleting.name}`}
					message="No business is on this plan, so it can be deleted. Businesses' past billing history keeps its name."
					confirmLabel="Delete plan"
					danger
					onClose={() => setDeleting(null)}
					onConfirm={async (reason) => {
						try {
							await platformApi.deletePlan(deleting.id, reason)
						} catch (err) {
							throw new Error(errorMessage(err))
						}
						await queryClient.invalidateQueries({ queryKey: ["plans"] })
						queryClient.invalidateQueries({ queryKey: ["audit"] })
						toast.success(`Plan ${deleting.name} deleted`)
					}}
				/>
			)}
			{duplicating && (
				<DuplicatePlan
					plan={duplicating}
					onClose={() => setDuplicating(null)}
					onSaved={(name) => {
						setDuplicating(null)
						toast.success(`Plan duplicated as ${name}`)
					}}
				/>
			)}
		</>
	)
}

function matches(query: string, ...fields: string[]) {
	const needle = query.trim().toLowerCase()
	return !needle || fields.some((field) => field.toLowerCase().includes(needle))
}

/** A saved plan as the form body the API takes, with some fields changed. */
function toInput(plan: Plan, patch: Partial<PlanInput> = {}): PlanInput {
	return {
		name: plan.name,
		description: plan.description,
		price: plan.price.toFixed(2),
		currency: plan.currency,
		cycle: plan.cycle,
		trial_days: plan.trial_days,
		grace_days: plan.grace_days,
		max_staff: plan.max_staff,
		modules: plan.modules,
		is_active: plan.is_active,
		...patch,
	}
}

/** A new plan with the same price, limits and modules under another name, as POS's "Duplicate plan". No business moves. */
function DuplicatePlan({ plan, onClose, onSaved }: { plan: Plan; onClose: () => void; onSaved: (name: string) => void }) {
	const queryClient = useQueryClient()
	const [name, setName] = useState(`${plan.name} copy`)
	const [touched, setTouched] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState("")
	const problem = planProblems(toInput(plan, { name })).name
	const save = async () => {
		setTouched(true)
		if (problem) return
		setBusy(true)
		setError("")
		try {
			await platformApi.createPlan(toInput(plan, { name: name.trim() }))
			await queryClient.invalidateQueries({ queryKey: ["plans"] })
			onSaved(name.trim())
		} catch (err) {
			setError(errorMessage(err))
			setBusy(false)
		}
	}
	return (
		<Modal
			title={`Duplicate plan — ${plan.name}`}
			onClose={busy ? () => {} : onClose}
			foot={
				<>
					<span className="sa-foot-spacer" />
					<button type="button" className="sa-btn" onClick={onClose} disabled={busy}>
						Cancel
					</button>
					<button type="button" className="sa-btn primary" onClick={save} disabled={busy}>
						{busy ? "Working…" : "Duplicate plan"}
					</button>
				</>
			}
		>
			<p className="sa-modal-note">A new plan with the same price, user limit, trial and modules. No business is moved onto it.</p>
			<TextField label="New plan name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} error={touched ? problem : undefined} />
			{error && <Alert kind="error">{error}</Alert>}
		</Modal>
	)
}

/** The plan editor, laid out like the POS console's (PricingPlanModal): a note on who the change reaches, name and
 * description, the money and limits in two columns, the status as Active / Archived, the modules as kit check rows, and an
 * optional reason for the audit log. */
export function PlanForm({ plan, onClose, onSaved }: { plan: Plan | null; onClose: () => void; onSaved: (name: string) => void }) {
	const { currencies } = useSession()
	const queryClient = useQueryClient()
	const catalog = useQuery({ queryKey: ["module-catalog"], queryFn: platformApi.moduleCatalog })
	const isNew = plan === null
	const [input, setInput] = useState<PlanInput>(() =>
		plan
			? toInput(plan)
			: { name: "", description: "", price: "", currency: currencies[0]?.code ?? "AED", cycle: "monthly", trial_days: 14, grace_days: 7, max_staff: null, modules: [], is_active: true },
	)
	const [reason, setReason] = useState("")
	const [touched, setTouched] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState("")
	const problems = planProblems(input)
	const show = (key: keyof PlanInput) => (touched ? problems[key] : undefined)
	const on = plan?.businesses ?? 0
	const save = async () => {
		setTouched(true)
		if (Object.keys(problems).length > 0) return
		setBusy(true)
		setError("")
		try {
			const body: PlanInput = { ...input, name: input.name.trim(), price: input.price.trim(), reason: reason.trim() }
			if (plan) await platformApi.updatePlan(plan.id, body)
			else await platformApi.createPlan(body)
			queryClient.invalidateQueries({ queryKey: ["plans"] })
			queryClient.invalidateQueries({ queryKey: ["audit"] })
			onSaved(body.name)
		} catch (err) {
			setError(errorMessage(err))
			setBusy(false)
		}
	}
	return (
		<Modal
			title={isNew ? "New plan" : `Edit plan — ${plan.name}`}
			wide
			onClose={busy ? () => {} : onClose}
			foot={
				<>
					<span className="sa-foot-spacer" />
					<button type="button" className="sa-btn" onClick={onClose} disabled={busy}>
						Cancel
					</button>
					<button type="button" className="sa-btn primary" onClick={save} disabled={busy} aria-busy={busy}>
						{busy ? "Working…" : isNew ? "Create plan" : "Save plan"}
					</button>
				</>
			}
		>
			<p className="sa-modal-note">
				{isNew
					? "What a business pays and may use. A business can be put on it from its Current plan; several plans can be offered, e.g. Basic and Pro."
					: on > 0
						? `${on} business${on === 1 ? " is" : "es are"} on this plan and keep the price they were given until it is changed for them. Modules and the user limit reach them at once.`
						: "No business is on this plan yet."}
			</p>
			<div className="sa-grid-2">
				<TextField label="Plan name" required maxLength={80} placeholder="e.g. Basic, Pro" value={input.name} onChange={(e) => setInput({ ...input, name: e.target.value })} error={show("name")} />
				<div className="sa-field">
					<label>Status</label>
					<div className="sa-seg">
						{([true, false] as const).map((value) => (
							<button key={String(value)} type="button" aria-pressed={input.is_active === value} onClick={() => setInput({ ...input, is_active: value })}>
								{value ? "Active" : "Archived"}
							</button>
						))}
					</div>
					<span className="sa-hint">An archived plan can't be given to a business; businesses already on it stay.</span>
				</div>
			</div>
			<TextArea label="Description (optional)" rows={2} maxLength={500} value={input.description} onChange={(e) => setInput({ ...input, description: e.target.value })} />
			<div className="sa-grid-2">
				<TextField label="Price" required inputMode="decimal" placeholder="0.00" value={input.price} onChange={(e) => setInput({ ...input, price: e.target.value })} error={show("price")} hint="Per billing period, for the whole business." />
				<KitSelectField
					label="Currency"
					searchable
					value={input.currency}
					onChange={(v) => setInput({ ...input, currency: v })}
					options={currencies.map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` }))}
				/>
				<KitSelectField
					label="Billed"
					value={input.cycle}
					onChange={(v) => setInput({ ...input, cycle: v as PlanInput["cycle"] })}
					options={[
						{ value: "monthly", label: "Monthly" },
						{ value: "yearly", label: "Yearly" },
					]}
				/>
				<TextField
					label="Active users"
					inputMode="numeric"
					placeholder="No limit"
					value={input.max_staff ?? ""}
					onChange={(e) => setInput({ ...input, max_staff: e.target.value.trim() === "" ? null : Number(e.target.value) })}
					error={show("max_staff")}
					hint="Left empty, any number of users."
				/>
				<TextField label="Trial days" inputMode="numeric" value={input.trial_days} onChange={(e) => setInput({ ...input, trial_days: Number(e.target.value) })} error={show("trial_days")} hint="A new subscription starts as a trial for this long." />
				<TextField
					label="Grace days"
					inputMode="numeric"
					value={input.grace_days}
					onChange={(e) => setInput({ ...input, grace_days: Number(e.target.value) })}
					error={show("grace_days")}
					hint="How long an unpaid period still works before it is suspended."
				/>
			</div>
			<div className="sa-field">
				<label>Modules</label>
				<span className="sa-hint" style={{ marginBottom: 6 }}>
					Applies to every business on this plan straight away, also after the plan is edited later. A business still only sees the modules it is given.
				</span>
				{catalog.isPending ? (
					<Loading label="Loading modules" />
				) : catalog.isError ? (
					<ErrorState message={errorMessage(catalog.error)} onRetry={() => catalog.refetch()} />
				) : (
					<ModulePicker catalog={catalog.data} selected={input.modules} onChange={(modules) => setInput({ ...input, modules })} />
				)}
			</div>
			<div className="sa-field">
				<label htmlFor="plan-reason">Reason (optional — recorded in the audit log)</label>
				<textarea id="plan-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
			</div>
			{error && <p className="sa-error">{error}</p>}
		</Modal>
	)
}
