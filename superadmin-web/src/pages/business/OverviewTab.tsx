import { useState, type FormEvent } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import type { Business, BusinessDetail, BusinessStatus } from "../../api/types"
import { Stat } from "../../kit/components/Stat"
import { Alert } from "../../ui/Feedback"
import { Button, TextArea, TextField } from "../../ui/Form"
import { ConfirmWithReason } from "../../ui/Dialogs"
import { formatDateTime } from "../../ui/Status"
import { COUNTRY, EMAIL } from "../validation"

export type LifecycleAction = "suspend" | "reactivate" | "archive" | "restore"

export const LIFECYCLE: Record<LifecycleAction, { title: string; label: string; message: string; danger: boolean }> = {
	suspend: {
		title: "Suspend business",
		label: "Suspend",
		message: "Its users are signed out at once and cannot sign in until the business is reactivated. No data is changed.",
		danger: true,
	},
	reactivate: { title: "Reactivate business", label: "Reactivate", message: "Its users can sign in again.", danger: false },
	archive: {
		title: "Archive business",
		label: "Archive",
		message: "Use this when the business has stopped using CloudHouse. Its users cannot sign in and it is hidden from the default list. Nothing is deleted, and it can be restored.",
		danger: true,
	},
	restore: { title: "Restore business", label: "Restore", message: "The business becomes active again and its users can sign in.", danger: false },
}

/** The lifecycle changes open to a business in its status. Suspending or archiving never deletes data. */
export function lifecycleActions(status: BusinessStatus): LifecycleAction[] {
	return status === "active" ? ["suspend", "archive"] : status === "suspended" ? ["reactivate", "archive"] : ["restore"]
}

/** Asks for the reason, then suspends, reactivates, archives or restores the business. */
export function LifecycleDialog({ business, action, onClose, onDone }: { business: Business; action: LifecycleAction; onClose: () => void; onDone: (message: string) => void }) {
	const queryClient = useQueryClient()
	return (
		<ConfirmWithReason
			title={LIFECYCLE[action].title}
			message={
				<>
					<strong>{business.name}</strong>: {LIFECYCLE[action].message}
				</>
			}
			confirmLabel={LIFECYCLE[action].label}
			danger={LIFECYCLE[action].danger}
			onClose={onClose}
			onConfirm={async (reason) => {
				try {
					await platformApi.lifecycle(business.id, action, reason)
				} catch (err) {
					throw new Error(errorMessage(err))
				}
				queryClient.invalidateQueries({ queryKey: ["business", business.id] })
				queryClient.invalidateQueries({ queryKey: ["businesses"] })
				queryClient.invalidateQueries({ queryKey: ["dashboard"] })
				queryClient.invalidateQueries({ queryKey: ["audit"] })
				onDone(`${LIFECYCLE[action].label}: done`)
			}}
		/>
	)
}

export function OverviewTab({ detail, notice, onNotice }: { detail: BusinessDetail; notice?: string; onNotice?: (message: string) => void }) {
	const { business, stats } = detail
	const queryClient = useQueryClient()
	const [saved, setSaved] = useState("")
	const done = notice || saved
	return (
		<>
			{done && (
				<Alert
					kind="success"
					onClose={() => {
						setSaved("")
						onNotice?.("")
					}}
				>
					{done}
				</Alert>
			)}
			{business.status !== "active" && (
				<Alert kind="warning">
					This business is {business.status}
					{business.status_reason ? `: ${business.status_reason}` : ""}. Its users cannot sign in.
				</Alert>
			)}
			<section className="sa-cards sa-detail-stats">
				<Stat label="Users" value={`${stats.active_users} active`} sub={`${stats.users} in total · ${stats.admins} admin${stats.admins === 1 ? "" : "s"}`} />
				<Stat label="Customers" value={stats.customers} />
				<Stat label="Invoices" value={stats.invoices} sub={`Last: ${formatDateTime(stats.last_invoice_at)}`} />
				<Stat label="Last sign-in" value={formatDateTime(stats.last_login_at)} sub={`${stats.expenses} expenses`} />
			</section>
			<div className="sa-detail-grid">
				<DetailsForm
					detail={detail}
					onSaved={() => {
						setSaved("Business details saved")
						queryClient.invalidateQueries({ queryKey: ["business", business.id] })
						queryClient.invalidateQueries({ queryKey: ["businesses"] })
						queryClient.invalidateQueries({ queryKey: ["dashboard"] })
						queryClient.invalidateQueries({ queryKey: ["audit"] })
					}}
				/>
				<section className="sa-panel">
					<h3>Status</h3>
					<dl className="sa-kv">
						<dt>Status</dt>
						<dd>
							<span className={`sa-chip ${business.status}`}>{business.status}</span>
						</dd>
						<dt>Changed</dt>
						<dd>{formatDateTime(business.status_changed_at)}</dd>
						<dt>Reason</dt>
						<dd>{business.status_reason || "—"}</dd>
						<dt>Currency</dt>
						<dd>{business.currency}</dd>
						<dt>Time zone</dt>
						<dd>{business.timezone}</dd>
						<dt>Created</dt>
						<dd>{formatDateTime(business.created_at)}</dd>
					</dl>
					<p className="sa-hint" style={{ marginTop: 12 }}>
						Suspend, reactivate, archive or restore from <strong>Actions</strong> above. None of them deletes data, and each can be undone.
					</p>
				</section>
			</div>
		</>
	)
}

function DetailsForm({ detail, onSaved }: { detail: BusinessDetail; onSaved: () => void }) {
	const b = detail.business
	const [form, setForm] = useState({
		name: b.name,
		contact_name: b.contact_name,
		contact_email: b.contact_email,
		contact_phone: b.contact_phone,
		address: b.address,
		country: b.country,
	})
	const [errors, setErrors] = useState<Record<string, string>>({})
	const save = useMutation({ mutationFn: () => platformApi.updateBusiness(b.id, form), onSuccess: onSaved })
	const set = (key: keyof typeof form, value: string) => setForm((prev) => ({ ...prev, [key]: value }))
	const submit = (event: FormEvent) => {
		event.preventDefault()
		const e: Record<string, string> = {}
		if (!form.name.trim()) e.name = "Business name is mandatory"
		if (!COUNTRY.test(form.country)) e.country = "Two-letter country code"
		if (form.contact_email && !EMAIL.test(form.contact_email.trim())) e.contact_email = "Enter a valid email"
		setErrors(e)
		if (Object.keys(e).length === 0) save.mutate()
	}
	return (
		<form className="sa-panel" onSubmit={submit} noValidate>
			<h3>Business details</h3>
			{save.isError && <Alert kind="error">{errorMessage(save.error)}</Alert>}
			<TextField label="Business name" required value={form.name} onChange={(e) => set("name", e.target.value)} error={errors.name} />
			<TextField label="Code" value={b.code} disabled hint="The code cannot be changed." />
			<div className="sa-grid-2">
				<TextField label="Contact person" value={form.contact_name} onChange={(e) => set("contact_name", e.target.value)} />
				<TextField label="Country" maxLength={2} value={form.country} onChange={(e) => set("country", e.target.value.toUpperCase())} error={errors.country} />
			</div>
			<div className="sa-grid-2">
				<TextField label="Contact email" type="email" value={form.contact_email} onChange={(e) => set("contact_email", e.target.value)} error={errors.contact_email} />
				<TextField label="Contact phone" value={form.contact_phone} onChange={(e) => set("contact_phone", e.target.value)} />
			</div>
			<TextArea label="Address" rows={2} value={form.address} onChange={(e) => set("address", e.target.value)} />
			<Button type="submit" busy={save.isPending}>
				Save details
			</Button>
		</form>
	)
}
