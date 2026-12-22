import { useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import type { Plan, PlanInput } from "../../api/types"
import { useSession } from "../../auth/session"
import { Alert, EmptyState, ErrorState, Loading } from "../../ui/Feedback"
import { Button, SelectField, TextArea, TextField } from "../../ui/Form"
import { Modal } from "../../ui/Dialogs"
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

/** Plans of the optional billing pack: price, user limit and included modules. */
export function PlansPage() {
	const { features } = useSession()
	const plans = useQuery({ queryKey: ["plans"], queryFn: platformApi.plans, enabled: features.billing })
	const [editing, setEditing] = useState<Plan | "new" | null>(null)
	const [done, setDone] = useState("")
	if (!features.billing) {
		return <EmptyState title="Billing is turned off">The API runs without the billing pack (SAAS_BILLING_ENABLED is not true), so no business is limited by a plan.</EmptyState>
	}
	return (
		<>
			<div className="sa-toolbar">
				<p className="sa-hint" style={{ flex: 1, margin: 0 }}>
					Price changes apply to new subscriptions; modules and user limits apply to everyone on the plan.
				</p>
				<Button onClick={() => setEditing("new")}>+ New plan</Button>
			</div>
			{done && (
				<Alert kind="success" onClose={() => setDone("")}>
					{done}
				</Alert>
			)}
			{plans.isPending ? (
				<Loading label="Loading plans" />
			) : plans.isError ? (
				<ErrorState message={errorMessage(plans.error)} onRetry={() => plans.refetch()} />
			) : plans.data.length === 0 ? (
				<EmptyState title="No plans yet">Create a plan, then assign it to businesses from their Billing tab.</EmptyState>
			) : (
				<section className="card">
					<div className="table-wrap">
						<table>
							<thead>
								<tr>
									<th>Plan</th>
									<th>Price</th>
									<th>Users</th>
									<th>Trial / grace</th>
									<th>Modules</th>
									<th />
								</tr>
							</thead>
							<tbody>
								{plans.data.map((plan) => (
									<tr key={plan.id}>
										<td>
											<strong>{plan.name}</strong> {!plan.is_active && <span className="sa-chip archived">Not offered</span>}
											<div className="muted small">{plan.description}</div>
										</td>
										<td>
											{plan.currency} {plan.price.toFixed(2)} / {cycleLabel(plan.cycle)}
										</td>
										<td>{plan.max_staff ?? "No limit"}</td>
										<td>
											{plan.trial_days} / {plan.grace_days} days
										</td>
										<td className="small">{plan.modules.join(", ")}</td>
										<td>
											<Button kind="secondary" onClick={() => setEditing(plan)}>
												Edit
											</Button>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</section>
			)}
			{editing && (
				<PlanForm
					plan={editing === "new" ? null : editing}
					onClose={() => setEditing(null)}
					onSaved={(name) => {
						setEditing(null)
						setDone(`Plan ${name} saved`)
					}}
				/>
			)}
		</>
	)
}

export function PlanForm({ plan, onClose, onSaved }: { plan: Plan | null; onClose: () => void; onSaved: (name: string) => void }) {
	const { currencies } = useSession()
	const queryClient = useQueryClient()
	const catalog = useQuery({ queryKey: ["module-catalog"], queryFn: platformApi.moduleCatalog })
	const [input, setInput] = useState<PlanInput>(() =>
		plan
			? { ...plan, price: plan.price.toFixed(2) }
			: { name: "", description: "", price: "", currency: currencies[0]?.code ?? "AED", cycle: "monthly", trial_days: 14, grace_days: 7, max_staff: null, modules: [], is_active: true },
	)
	const [touched, setTouched] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState("")
	const problems = planProblems(input)
	const show = (key: keyof PlanInput) => (touched ? problems[key] : undefined)
	const save = async () => {
		setTouched(true)
		if (Object.keys(problems).length > 0) return
		setBusy(true)
		setError("")
		try {
			const body = { ...input, name: input.name.trim(), price: input.price.trim() }
			if (plan) await platformApi.updatePlan(plan.id, body)
			else await platformApi.createPlan(body)
			queryClient.invalidateQueries({ queryKey: ["plans"] })
			onSaved(body.name)
		} catch (err) {
			setError(errorMessage(err))
			setBusy(false)
		}
	}
	return (
		<Modal title={plan ? `Edit ${plan.name}` : "New plan"} onClose={busy ? () => {} : onClose}>
			<TextField label="Name" required maxLength={80} value={input.name} onChange={(e) => setInput({ ...input, name: e.target.value })} error={show("name")} />
			<TextArea label="Description" rows={2} maxLength={500} value={input.description} onChange={(e) => setInput({ ...input, description: e.target.value })} />
			<div className="grid grid-2">
				<TextField label="Price" required inputMode="decimal" value={input.price} onChange={(e) => setInput({ ...input, price: e.target.value })} error={show("price")} />
				<SelectField
					label="Currency"
					value={input.currency}
					onChange={(e) => setInput({ ...input, currency: e.target.value })}
					options={currencies.map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` }))}
				/>
				<SelectField
					label="Billed"
					value={input.cycle}
					onChange={(e) => setInput({ ...input, cycle: e.target.value as PlanInput["cycle"] })}
					options={[
						{ value: "monthly", label: "Monthly" },
						{ value: "yearly", label: "Yearly" },
					]}
				/>
				<TextField
					label="Active users (empty: no limit)"
					inputMode="numeric"
					value={input.max_staff ?? ""}
					onChange={(e) => setInput({ ...input, max_staff: e.target.value.trim() === "" ? null : Number(e.target.value) })}
					error={show("max_staff")}
				/>
				<TextField label="Trial days" inputMode="numeric" value={input.trial_days} onChange={(e) => setInput({ ...input, trial_days: Number(e.target.value) })} error={show("trial_days")} />
				<TextField
					label="Grace days after an unpaid period"
					inputMode="numeric"
					value={input.grace_days}
					onChange={(e) => setInput({ ...input, grace_days: Number(e.target.value) })}
					error={show("grace_days")}
				/>
			</div>
			<h3>Included modules</h3>
			{catalog.isPending ? (
				<Loading label="Loading modules" />
			) : catalog.isError ? (
				<ErrorState message={errorMessage(catalog.error)} onRetry={() => catalog.refetch()} />
			) : (
				<ModulePicker catalog={catalog.data} selected={input.modules} onChange={(modules) => setInput({ ...input, modules })} />
			)}
			<label className="checkbox">
				<input type="checkbox" checked={input.is_active} onChange={(e) => setInput({ ...input, is_active: e.target.checked })} />
				<span>Offered (can be assigned to businesses)</span>
			</label>
			{error && <Alert kind="error">{error}</Alert>}
			<div className="modal-actions">
				<Button kind="secondary" onClick={onClose} disabled={busy}>
					Cancel
				</Button>
				<Button onClick={save} busy={busy}>
					Save plan
				</Button>
			</div>
		</Modal>
	)
}
