import type { ReactNode } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import { toast } from "../../ui/toast"
import type { Business, BusinessDetail, BusinessStatus, Subscription } from "../../api/types"
import { GrantChips } from "../../kit/components/GrantChips"
import { Stat } from "../../kit/components/Stat"
import { ConfirmWithReason } from "../../ui/Dialogs"
import { formatDate } from "../../ui/Status"
import { useSession } from "../../auth/session"
import { SubscriptionPill } from "../billing/BillingTab"

export type LifecycleAction = "suspend" | "reactivate" | "archive" | "restore"

export const LIFECYCLE: Record<LifecycleAction, { title: string; label: string; done: string; message: string; danger: boolean }> = {
	suspend: {
		title: "Suspend business",
		label: "Suspend",
		done: "suspended",
		message: "Its users are signed out at once and cannot sign in until the business is reactivated. No data is changed.",
		danger: true,
	},
	reactivate: { title: "Reactivate business", label: "Reactivate", done: "reactivated", message: "Its users can sign in again.", danger: false },
	archive: {
		title: "Archive business",
		label: "Archive",
		done: "archived",
		message: "Use this when the business has stopped using CloudHouse. Its users cannot sign in and it is hidden from the default list. Nothing is deleted, and it can be restored.",
		danger: true,
	},
	restore: { title: "Restore business", label: "Restore", done: "restored", message: "The business becomes active again and its users can sign in.", danger: false },
}

/** The lifecycle changes open to a business in its status. Suspending or archiving never deletes data. */
export function lifecycleActions(status: BusinessStatus): LifecycleAction[] {
	return status === "active" ? ["suspend", "archive"] : status === "suspended" ? ["reactivate", "archive"] : ["restore"]
}

/** Asks for the reason, then suspends, reactivates, archives or restores the business. Laid out like the POS console's
 * business action dialog: "Suspend business — name", its note, the reason, and the action named on the button. */
export function LifecycleDialog({ business, action, onClose, onDone }: { business: Business; action: LifecycleAction; onClose: () => void; onDone: () => void }) {
	const queryClient = useQueryClient()
	return (
		<ConfirmWithReason
			title={`${LIFECYCLE[action].title} — ${business.name}`}
			message={LIFECYCLE[action].message}
			confirmLabel={LIFECYCLE[action].title}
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
				toast.success(`${business.name}: ${LIFECYCLE[action].done}`)
				onDone()
			}}
		/>
	)
}

/** Where each "Change" link on the overview leads: a wizard step, one of the business page's dialogs, or its Users tab. */
export type OverviewChange = "profile" | "modules" | "settings" | "logo" | "billing" | "users"

const Change = ({ onClick, label = "Change" }: { onClick: () => void; label?: string }) => (
	<>
		{" "}
		<button type="button" className="sa-link-btn" onClick={onClick}>
			{label}
		</button>
	</>
)

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
	<>
		<dt>{label}</dt>
		<dd>{children}</dd>
	</>
)

const priceOf = (sub: Subscription) => `${sub.currency} ${sub.price.toFixed(2)} / ${sub.cycle === "yearly" ? "year" : "month"}`
const isPast = (date: string | null | undefined) => !!date && new Date(date) < new Date()

/** One business at a glance, laid out as the POS console's Overview: three stat cards (Seats in use, Staff logins,
 * Renews / expires), then Current plan and Business details side by side. Where POS lists its sub-shops, Transport
 * shows the invoice and tax settings each business prints with. Every value is read-only; its "Change" link opens
 * what edits it. */
export function OverviewTab({ detail, onChange }: { detail: BusinessDetail; onChange: (what: OverviewChange) => void }) {
	const { business, stats, settings, modules } = detail
	const open = business.status !== "archived"
	const { features } = useSession()
	const billing = useQuery({ queryKey: ["billing", business.id], queryFn: () => platformApi.billing(business.id), enabled: features.billing })
	const members = useQuery({ queryKey: ["users", business.id], queryFn: () => platformApi.users(business.id) })
	const sub = features.billing ? billing.data?.subscription ?? null : null
	const limit = features.billing ? billing.data?.plan?.max_staff ?? null : null
	const full = limit != null && stats.active_users >= limit
	const expired = isPast(sub?.period_end)
	// the account the business was created with: its earliest active staff member (POS shows its shop admin here)
	const first = (members.data ?? []).filter((m) => m.is_active).sort((a, b) => a.id - b.id)[0]
	return (
		<>
			<section className="sa-cards sa-detail-stats">
				<Stat
					label="Seats in use"
					value={limit != null ? `${stats.active_users} / ${limit}` : stats.active_users}
					sub={limit == null ? "No user limit" : full ? "All seats taken" : `${Math.max(limit - stats.active_users, 0)} free`}
					tone={full ? "amber" : "violet"}
				/>
				<Stat label="Staff logins" value={stats.active_users} />
				<Stat label="Renews / expires" value={sub?.period_end ? formatDate(sub.period_end) : "—"} sub={expired ? "Expired" : sub?.period_end ? "next renewal" : "Not billed"} tone={expired ? "amber" : "violet"} />
			</section>

			<div className="sa-detail-grid">
				<section className="sa-panel">
					<h3>Current plan</h3>
					{billing.isError ? (
						<p className="sa-error">{errorMessage(billing.error)}</p>
					) : (
						<dl className="sa-kv">
							<Row label="Plan">
								{features.billing && billing.isPending ? "…" : billing.data?.plan?.name ?? "No plan · Not billed"}
								{features.billing && open && <Change onClick={() => onChange("billing")} />}
							</Row>
							<Row label="Price">{sub ? priceOf(sub) : "Not billed"}</Row>
							<Row label="Renews / expires">
								<span style={{ color: expired ? "var(--sa-red)" : undefined }}>
									{sub?.period_end ? formatDate(sub.period_end) : "—"}
									{expired && " (expired)"}
								</span>
								{sub && sub.status !== "active" && (
									<>
										{" "}
										<SubscriptionPill status={sub.status} />
									</>
								)}
								{sub && open && <Change onClick={() => onChange("billing")} />}
							</Row>
							<Row label="Seats">
								{`${stats.active_users} staff in use${limit != null ? ` of ${limit}` : ""}`}
								{open && <Change onClick={() => onChange("users")} label="Manage" />}
							</Row>
						</dl>
					)}
				</section>

				<section className="sa-panel">
					<h3>Business details</h3>
					<dl className="sa-kv">
						<Row label="Legal name">{business.name}</Row>
						<Row label="First staff login">
							{members.isPending ? "…" : first?.email ?? "—"}
							{open && <Change onClick={() => onChange("users")} />}
						</Row>
						<Row label="Contact">{business.contact_name || "—"}</Row>
						<Row label="Phone">{business.contact_phone || "—"}</Row>
						<Row label="Email">{business.contact_email || "—"}</Row>
						<Row label="Country">{business.country || "—"}</Row>
						<Row label="Currency · time zone">
							{business.currency} · {business.timezone}
						</Row>
						<Row label="Address">{business.address || "—"}</Row>
						<Row label="Logo">
							{business.logo_updated_at ? `Set ${formatDate(business.logo_updated_at)}` : "Not set"}
							{open && <Change onClick={() => onChange("logo")} />}
						</Row>
						<Row label="Modules">
							<GrantChips values={modules.filter((m) => m.enabled && !m.core).map((m) => m.key)} label={(key) => modules.find((m) => m.key === key)?.name ?? key} emptyLabel="Core only" />
							{open && <Change onClick={() => onChange("modules")} />}
						</Row>
						<Row label="Created">{formatDate(business.created_at)}</Row>
					</dl>
				</section>
			</div>

			<section className="sa-panel">
				<h3>
					Invoice &amp; tax
					{open && <Change onClick={() => onChange("settings")} label="Change" />}
				</h3>
				<dl className="sa-kv sa-kv-full">
					<Row label="Next invoice">{settings.invoice_number_preview || "—"}</Row>
					<Row label="Name on invoices">{settings.company_name || "—"}</Row>
					<Row label={settings.tax_id_label || "Tax number"}>{settings.company_trn || "—"}</Row>
					<Row label="Tax name">{settings.tax_label || "—"}</Row>
					<Row label="Payment terms">{settings.default_payment_terms || "—"}</Row>
					<Row label="Bank">{[settings.bank_name, settings.bank_account_no, settings.bank_iban].filter(Boolean).join(" · ") || "—"}</Row>
				</dl>
			</section>
		</>
	)
}
