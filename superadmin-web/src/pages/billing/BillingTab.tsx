import { useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import { toast } from "../../ui/toast"
import type { BillingOverview, BillingPayment, Charge, SubscriptionStatus } from "../../api/types"
import { Alert, EmptyState, ErrorState, Loading } from "../../ui/Feedback"
import { KitSelectField, TextField } from "../../ui/Form"
import { ConfirmWithReason, Modal, ReasonBox } from "../../ui/Dialogs"
import { formatDate, formatDateTime } from "../../ui/Status"
import { MONEY, cycleLabel } from "./PlansPage"
import { TruncText } from "../../kit/components/TruncText"

export const SUBSCRIPTION_STATUS: Record<SubscriptionStatus, { label: string; note: string }> = {
	trial: { label: "Trial", note: "Works normally until the trial ends." },
	active: { label: "Active", note: "Works normally until the end of the period." },
	past_due: { label: "Past due", note: "Still works; the app shows a payment reminder. Suspended automatically after the grace period." },
	suspended: { label: "Suspended", note: "Nobody can sign in until the status changes. No data is changed." },
	cancelled: { label: "Cancelled", note: "Nobody can sign in. No data is changed." },
}

const PAYMENT_MODES: { value: BillingPayment["mode"]; label: string }[] = [
	{ value: "bank_transfer", label: "Bank transfer" },
	{ value: "cash", label: "Cash" },
	{ value: "cheque", label: "Cheque" },
	{ value: "other", label: "Other" },
]

// the admin's own calendar day (toISOString would give the UTC day: yesterday early in the morning east of UTC)
const today = () => {
	const now = new Date()
	return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
}

export function SubscriptionPill({ status }: { status: SubscriptionStatus }) {
	// the kit's chips: trial and past due amber, active green, suspended red, cancelled grey
	return <span className={`sa-chip ${status}`}>{SUBSCRIPTION_STATUS[status].label}</span>
}

function money(amount: number, currency: string) {
	return `${currency} ${amount.toFixed(2)}`
}

type Dialog = { kind: "assign" } | { kind: "status" } | { kind: "charge" } | { kind: "pay"; charge: Charge } | { kind: "cancel"; charge: Charge }

/** The optional billing pack for one business: plan, status, charges and payments recorded by hand. */
export function BillingTab({ businessId }: { businessId: number }) {
	const queryClient = useQueryClient()
	const billing = useQuery({ queryKey: ["billing", businessId], queryFn: () => platformApi.billing(businessId) })
	const [dialog, setDialog] = useState<Dialog | null>(null)
	const saved = (overview: BillingOverview, message: string) => {
		queryClient.setQueryData(["billing", businessId], overview)
		queryClient.invalidateQueries({ queryKey: ["audit"] })
		toast.success(message)
		setDialog(null)
	}
	if (billing.isPending) return <Loading label="Loading billing" />
	if (billing.isError) return <ErrorState message={errorMessage(billing.error)} onRetry={() => billing.refetch()} />
	const { subscription, plan, charges, history, active_users } = billing.data
	return (
		<>
			<Alert kind="info">
				There is no payment provider: charges and payments here are recorded by hand for money actually received. Nothing is charged to a card.
			</Alert>
			<div className="sa-panel">
				<div className="sa-panel-head">
					<h3>Subscription</h3>
					<div className="sa-actions">
						{subscription && (
							<button type="button" className="sa-btn" onClick={() => setDialog({ kind: "status" })}>
								Change status
							</button>
						)}
						<button type="button" className="sa-btn primary" onClick={() => setDialog({ kind: "assign" })}>
							{subscription ? "Change plan" : "Assign a plan"}
						</button>
					</div>
				</div>
				{!subscription || !plan ? (
					<EmptyState title="No subscription">This business is not limited by billing.</EmptyState>
				) : (
					<>
						{subscription.status === "past_due" && <Alert kind="warning">Payment is overdue. The app shows a reminder to the business.</Alert>}
						{(subscription.status === "suspended" || subscription.status === "cancelled") && (
							<Alert kind="error">Nobody in this business can sign in because of its subscription.</Alert>
						)}
						<dl className="sa-kv">
							<dt>Plan</dt>
							<dd>{plan.name}</dd>
							<dt>Status</dt>
							<dd>
								<SubscriptionPill status={subscription.status} /> {subscription.status_reason && <span className="sa-biz-sub">{subscription.status_reason}</span>}
							</dd>
							<dt>Price</dt>
							<dd>
								{money(subscription.price, subscription.currency)} / {cycleLabel(subscription.cycle)}
							</dd>
							<dt>Period</dt>
							<dd>
								{formatDate(subscription.starts_on)} – {subscription.period_end ? formatDate(subscription.period_end) : "open-ended"} · {subscription.grace_days} days' grace
							</dd>
							<dt>Active users</dt>
							<dd>
								{active_users} of {plan.max_staff ?? "unlimited"}
							</dd>
							<dt>Modules in use</dt>
							<dd>{billing.data.effective_modules.join(", ")}</dd>
						</dl>
					</>
				)}
			</div>

			<div className="sa-panel">
				<div className="sa-panel-head">
					<h3>Charges</h3>
					<button type="button" className="sa-btn" onClick={() => setDialog({ kind: "charge" })}>
						+ Add charge
					</button>
				</div>
				{charges.length === 0 ? (
					<EmptyState title="No charges" />
				) : (
					<div className="sa-panel-table">
						<table className="sa-table sa-table-compact">
							<thead>
								<tr>
									<th>Due</th>
									<th>Description</th>
									<th>Amount</th>
									<th>Received</th>
									<th>Status</th>
									<th aria-label="Actions" />
								</tr>
							</thead>
							<tbody>
								{charges.map((charge) => (
									<tr key={charge.id}>
										<td>{formatDate(charge.due_on)}</td>
										<td>{charge.description}</td>
										<td>{money(charge.amount, charge.currency)}</td>
										<td>{money(charge.paid_amount, charge.currency)}</td>
										<td>
											<span className={`sa-chip ${charge.status === "due" ? "pending" : charge.status === "paid" ? "completed" : "cancelled"}`}>
												{charge.status === "due" ? "Due" : charge.status === "paid" ? "Paid" : "Cancelled"}
											</span>
										</td>
										<td className="sa-actions">
											{charge.status === "due" && (
												<>
													<button type="button" className="sa-btn" onClick={() => setDialog({ kind: "pay", charge })}>
														Record payment
													</button>
													{charge.paid_amount === 0 && (
														<button type="button" className="sa-btn danger" onClick={() => setDialog({ kind: "cancel", charge })}>
															Cancel
														</button>
													)}
												</>
											)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
			</div>

			<div className="sa-panel">
				<h3>History</h3>
				{history.length === 0 ? (
					<EmptyState title="No changes yet" />
				) : (
					<div className="sa-panel-table">
						<table className="sa-table sa-table-compact">
							<thead>
								<tr>
									<th>When</th>
									<th>Plan</th>
									<th>Status</th>
									<th>By</th>
									<th>Reason</th>
								</tr>
							</thead>
							<tbody>
								{history.map((event) => (
									<tr key={event.id}>
										<td>{formatDateTime(event.created_at)}</td>
										<td>{event.plan_name}</td>
										<td>{event.from_status && event.from_status !== event.to_status ? `${event.from_status} → ${event.to_status}` : event.to_status}</td>
										<td>{event.admin_email || "automatic"}</td>
										<td>
											<TruncText text={event.reason} />
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
			</div>

			{dialog?.kind === "assign" && <AssignPlanDialog businessId={businessId} current={plan?.id} onClose={() => setDialog(null)} onSaved={(o) => saved(o, "Subscription saved")} />}
			{dialog?.kind === "status" && subscription && (
				<StatusDialog businessId={businessId} current={subscription.status} onClose={() => setDialog(null)} onSaved={(o) => saved(o, "Status changed")} />
			)}
			{dialog?.kind === "charge" && <ChargeDialog businessId={businessId} onClose={() => setDialog(null)} onSaved={(o) => saved(o, "Charge added")} />}
			{dialog?.kind === "pay" && <PaymentDialog businessId={businessId} charge={dialog.charge} onClose={() => setDialog(null)} onSaved={(o) => saved(o, "Payment recorded")} />}
			{dialog?.kind === "cancel" && (
				<ConfirmWithReason
					title="Cancel charge"
					message={`${dialog.charge.description}: ${money(dialog.charge.amount, dialog.charge.currency)} will no longer be due.`}
					confirmLabel="Cancel charge"
					danger
					onClose={() => setDialog(null)}
					onConfirm={async (reason) => {
						try {
							saved(await platformApi.cancelCharge(businessId, dialog.charge.id, reason), "Charge cancelled")
						} catch (err) {
							throw new Error(errorMessage(err))
						}
					}}
				/>
			)}
		</>
	)
}

function useSubmit(onSaved: (overview: BillingOverview) => void) {
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState("")
	const run = async (request: () => Promise<BillingOverview>) => {
		setBusy(true)
		setError("")
		try {
			onSaved(await request())
		} catch (err) {
			setError(errorMessage(err))
			setBusy(false)
		}
	}
	return { busy, error, run }
}

/** A billing dialog's footer, as the console kit draws it: Cancel and the action on the right, "Working…" while saving. */
function Actions({ busy, label, onClose, onSave, danger }: { busy: boolean; label: string; onClose: () => void; onSave: () => void; danger?: boolean }) {
	return (
		<>
			<span className="sa-foot-spacer" />
			<button type="button" className="sa-btn" onClick={onClose} disabled={busy}>
				Cancel
			</button>
			<button type="button" className={`sa-btn ${danger ? "danger" : "primary"}`} onClick={onSave} disabled={busy} aria-busy={busy}>
				{busy ? "Working…" : label}
			</button>
		</>
	)
}

function AssignPlanDialog({ businessId, current, onClose, onSaved }: { businessId: number; current?: number; onClose: () => void; onSaved: (o: BillingOverview) => void }) {
	const plans = useQuery({ queryKey: ["plans"], queryFn: platformApi.plans })
	const offered = (plans.data ?? []).filter((p) => p.is_active)
	const [planId, setPlanId] = useState<string>(current ? String(current) : "")
	const [reason, setReason] = useState("")
	const [touched, setTouched] = useState(false)
	const { busy, error, run } = useSubmit(onSaved)
	const chosen = planId || String(offered[0]?.id ?? "")
	const invalid = reason.trim().length < 5 || !chosen
	return (
		<Modal
			title={current ? "Change plan" : "Assign a plan"}
			onClose={busy ? () => {} : onClose}
			foot={
				<Actions
					busy={busy}
					label="Save"
					onClose={onClose}
					onSave={() => {
						setTouched(true)
						if (!invalid) run(() => platformApi.assignPlan(businessId, { plan_id: Number(chosen), reason: reason.trim() }))
					}}
				/>
			}
		>
			{plans.isPending ? (
				<Loading label="Loading plans" />
			) : offered.length === 0 ? (
				<EmptyState title="No active plans">Create a plan, or restore an archived one, on Plans & Tiers first.</EmptyState>
			) : (
				<>
					<KitSelectField
						label="Plan"
						value={chosen}
						onChange={(v) => setPlanId(v)}
						options={offered.map((p) => ({ value: String(p.id), label: `${p.name} · ${p.currency} ${p.price.toFixed(2)} / ${cycleLabel(p.cycle)}` }))}
					/>
					<p className="sa-hint">
						{current
							? "The new plan's price applies from now on; the status and period stay the same. Its modules and user limit apply at once."
							: "A plan with a trial starts as a trial; otherwise it starts active for one billing period."}
					</p>
					<ReasonBox value={reason} onChange={setReason} error={touched && reason.trim().length < 5 ? "Please give a reason (at least 5 characters)" : undefined} />
				</>
			)}
			{error && <Alert kind="error">{error}</Alert>}
		</Modal>
	)
}

function StatusDialog({ businessId, current, onClose, onSaved }: { businessId: number; current: SubscriptionStatus; onClose: () => void; onSaved: (o: BillingOverview) => void }) {
	const [status, setStatus] = useState<SubscriptionStatus>(current)
	const [periodEnd, setPeriodEnd] = useState("")
	const [reason, setReason] = useState("")
	const [touched, setTouched] = useState(false)
	const { busy, error, run } = useSubmit(onSaved)
	const blocking = status === "suspended" || status === "cancelled"
	return (
		<Modal
			title="Change subscription status"
			onClose={busy ? () => {} : onClose}
			foot={
				<Actions
					busy={busy}
					danger={blocking}
					label={blocking ? `Set to ${SUBSCRIPTION_STATUS[status].label.toLowerCase()}` : "Save"}
					onClose={onClose}
					onSave={() => {
						setTouched(true)
						if (reason.trim().length >= 5) run(() => platformApi.setSubscriptionStatus(businessId, { status, reason: reason.trim(), period_end: periodEnd || undefined }))
					}}
				/>
			}
		>
			<KitSelectField
				label="Status"
				value={status}
				onChange={(v) => setStatus(v as SubscriptionStatus)}
				options={(Object.keys(SUBSCRIPTION_STATUS) as SubscriptionStatus[]).map((s) => ({ value: s, label: SUBSCRIPTION_STATUS[s].label }))}
			/>
			<div className={`sa-modal-note${blocking ? " danger" : ""}`}>{SUBSCRIPTION_STATUS[status].note}</div>
			<TextField label="New end of the period (optional, for a renewal)" type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
			<ReasonBox value={reason} onChange={setReason} error={touched && reason.trim().length < 5 ? "Please give a reason (at least 5 characters)" : undefined} />
			{error && <Alert kind="error">{error}</Alert>}
		</Modal>
	)
}

function ChargeDialog({ businessId, onClose, onSaved }: { businessId: number; onClose: () => void; onSaved: (o: BillingOverview) => void }) {
	const [description, setDescription] = useState("")
	const [amount, setAmount] = useState("")
	const [due, setDue] = useState(today())
	const [touched, setTouched] = useState(false)
	const { busy, error, run } = useSubmit(onSaved)
	const problems = {
		description: description.trim().length < 2 ? "Describe the charge" : undefined,
		amount: !MONEY.test(amount.trim()) || Number(amount) <= 0 ? "Enter an amount, for example 199.00" : undefined,
		due: due === "" ? "Choose the due date" : undefined,
	}
	return (
		<Modal
			title="Add charge"
			onClose={busy ? () => {} : onClose}
			foot={
				<Actions
					busy={busy}
					label="Add charge"
					onClose={onClose}
					onSave={() => {
						setTouched(true)
						if (!problems.description && !problems.amount && !problems.due) run(() => platformApi.createCharge(businessId, { description: description.trim(), amount: amount.trim(), due_on: due }))
					}}
				/>
			}
		>
			<TextField label="Description" required maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} error={touched ? problems.description : undefined} />
			<TextField label="Amount" required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={touched ? problems.amount : undefined} />
			<TextField label="Due on" required type="date" value={due} onChange={(e) => setDue(e.target.value)} error={touched ? problems.due : undefined} />
			{error && <Alert kind="error">{error}</Alert>}
		</Modal>
	)
}

export function PaymentDialog({ businessId, charge, onClose, onSaved }: { businessId: number; charge: Charge; onClose: () => void; onSaved: (o: BillingOverview) => void }) {
	const remaining = charge.amount - charge.paid_amount
	const [amount, setAmount] = useState(remaining.toFixed(2))
	const [paidOn, setPaidOn] = useState(today())
	const [mode, setMode] = useState<BillingPayment["mode"]>("bank_transfer")
	const [reference, setReference] = useState("")
	const [touched, setTouched] = useState(false)
	const { busy, error, run } = useSubmit(onSaved)
	const amountProblem = !MONEY.test(amount.trim()) || Number(amount) <= 0 ? "Enter the amount received" : Number(amount) > remaining + 1e-9 ? `At most ${remaining.toFixed(2)}` : undefined
	return (
		<Modal
			title="Record a payment received"
			onClose={busy ? () => {} : onClose}
			foot={
				<Actions
					busy={busy}
					label="Record payment"
					onClose={onClose}
					onSave={() => {
						setTouched(true)
						if (!amountProblem && paidOn) run(() => platformApi.recordPayment(businessId, charge.id, { amount: amount.trim(), paid_on: paidOn, mode, reference: reference.trim() }))
					}}
				/>
			}
		>
			<p className="sa-modal-note">
				For money already received for “{charge.description}” ({charge.currency} {remaining.toFixed(2)} still due). Nothing is charged to anyone. Do not enter card or account numbers.
			</p>
			<TextField label={`Amount (${charge.currency})`} required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={touched ? amountProblem : undefined} />
			<TextField label="Received on" required type="date" value={paidOn} max={today()} onChange={(e) => setPaidOn(e.target.value)} />
			<KitSelectField label="Received by" value={mode} onChange={(v) => setMode(v as BillingPayment["mode"])} options={PAYMENT_MODES} />
			<TextField label="Reference (optional)" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} hint="For example the bank transfer reference" />
			{error && <Alert kind="error">{error}</Alert>}
		</Modal>
	)
}
