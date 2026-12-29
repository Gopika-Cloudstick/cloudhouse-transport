import { useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { useQuery } from "@tanstack/react-query"
import { useNavigate, useParams, useSearchParams } from "react-router-dom"
import { platformApi } from "../api/platform"
import type { Business } from "../api/types"
import { errorMessage } from "../api/client"
import { toast } from "../ui/toast"
import { ActionMenu, type ActionItem } from "../kit/components/ActionMenu"
import { BackButton } from "../kit/components/BackButton"
import { DEFAULT_BRAND_COLOR } from "../kit/config/theme"
import { DetailTabs } from "../kit/components/DetailTabs"
import { SuperAdminIcon } from "../kit/components/SuperAdminIcon"
import { useLogoUrl } from "../ui/useLogoUrl"
import { useShell } from "../layout/Shell"
import { ErrorState, Loading } from "../ui/Feedback"
import { StatusPill } from "../ui/Status"
import { LIFECYCLE, LifecycleDialog, OverviewTab, lifecycleActions, type LifecycleAction, type OverviewChange } from "./business/OverviewTab"
import { UsersTab } from "./business/UsersTab"
import { SettingsTab } from "./business/SettingsTab"
import { BusinessActivity } from "./ActivityPage"
import { SupportTab } from "./support/SupportSessions"
import { Modal } from "../ui/Dialogs"
import { LoginAsDialog } from "./support/LoginAsDialog"
import { DangerTab } from "./business/DangerTab"
import { BillingTab } from "./billing/BillingTab"
import { useSession } from "../auth/session"
import { DemoExpiryChip } from "../kit/components/DemoControls"
import { ConvertDemoDialog, ExtendDemoDialog, isDemo } from "./business/DemoDialogs"
import { FeaturesDialog } from "./business/FeaturesDialog"
import { RebuildDialog } from "./business/ToolbarDialogs"

const TABS = [
	// POS's order: Overview, Activity log, then this product's own tabs (POS: WhatsApp, SMS & email)
	{ id: "overview", label: "Overview" },
	{ id: "activity", label: "Activity log" },
	{ id: "users", label: "Staff" },
	{ id: "support", label: "Support access" },
] as const

type TabKey = (typeof TABS)[number]["id"]
type Dialog = "settings" | "billing" | "data"

const DIALOG_TITLE: Record<Dialog, string> = { settings: "Invoice & tax", billing: "Billing", data: "Export & deletion" }

/** One business, opened from its row on the Businesses page, on the layout of the other CloudHouse consoles: the toolbar
 * (back · identity · Login as… · Edit details · Actions) in the frame's detail bar, then Overview, Users, Support access
 * and Activity log. Values are read-only on the page; each change opens the wizard or a dialog. */
export function BusinessDetailPage() {
	const id = Number(useParams().id)
	const navigate = useNavigate()
	const { detailBar, openWizard } = useShell()
	const [params, setParams] = useSearchParams()
	const [lifecycle, setLifecycle] = useState<LifecycleAction | null>(null)
	const [dialog, setDialog] = useState<Dialog | null>(null)
	const [loginAs, setLoginAs] = useState(false)
	const [features, setFeatures] = useState(false)
	const [rebuilding, setRebuilding] = useState(false)
	const [demoDialog, setDemoDialog] = useState<"extend" | "convert" | null>(null)
	const { features: server } = useSession()
	const tab = (TABS.find((t) => t.id === params.get("tab"))?.id ?? "overview") as TabKey
	const openTab = (key: string) => setParams(key === "overview" ? {} : { tab: key })
	const valid = Number.isFinite(id) && id > 0
	const query = useQuery({ queryKey: ["business", id], queryFn: () => platformApi.business(id), enabled: valid })

	const backButton = <BackButton label="All businesses" onClick={() => navigate("/")} />
	const placeToolbar = (bar: ReactNode) => (detailBar ? createPortal(bar, detailBar) : bar)

	if (!valid || query.isPending || query.isError) {
		return (
			<>
				{placeToolbar(<div className="sa-toolbar sa-detail-toolbar">{backButton}</div>)}
				{!valid ? (
					<ErrorState message="Business not found" />
				) : query.isPending ? (
					<Loading label="Loading the business" />
				) : (
					<ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
				)}
			</>
		)
	}

	const detail = query.data
	const { business } = detail
	const editable = business.status !== "archived"
	const supportOpen = business.status === "active" && !business.deletion_requested_at
	const edit = (step: "profile" | "modules" | "branding" = "profile") => openWizard(detail, step, toast.success)
	// the brand (colours and logo) is changed in the wizard's Branding step, as in POS
	const change = (what: OverviewChange) =>
		what === "profile" || what === "modules" || what === "branding" ? edit(what) : what === "users" ? openTab("users") : setDialog(what)
	const demo = isDemo(business)
	const actions: ActionItem[] = [
		// as POS's menu: billing first, then the demo's own steps, then suspend / archive, then the data
		...(server.billing ? [{ label: "Billing", onClick: () => setDialog("billing"), disabled: !editable }] : []),
		...(demo
			? [
					{ label: "Extend demo", onClick: () => setDemoDialog("extend"), disabled: !editable },
					{ label: "Convert to production", onClick: () => setDemoDialog("convert"), tone: "primary" as const, disabled: !editable },
				]
			: []),
		// as POS: Suspend / Reactivate sits with billing in plain text, and one divider leads into the destructive actions in red
		...lifecycleActions(business.status)
			.filter((action) => action !== "archive")
			.map((action) => ({ label: LIFECYCLE[action].label, onClick: () => setLifecycle(action) })),
		// POS's per-business Rebuild; in Transport it re-derives the invoice figures from the payments
		{ label: "Rebuild", onClick: () => setRebuilding(true) },
		{ label: "Export data", onClick: () => setDialog("data") },
		...(lifecycleActions(business.status).includes("archive")
			? [{ label: LIFECYCLE.archive.label, onClick: () => setLifecycle("archive"), tone: "danger" as const, divider: true }]
			: []),
		{
			label: business.deletion_requested_at ? "Deletion scheduled…" : "Delete permanently",
			onClick: () => setDialog("data"),
			tone: "danger" as const,
			divider: !lifecycleActions(business.status).includes("archive"),
		},
	]

	return (
		<div className="sa-detail">
			{placeToolbar(
				<div className="sa-toolbar sa-detail-toolbar">
					{backButton}
					<Identity business={business} />
					<span className="sa-foot-spacer" />
					{demo && (
						<>
							<span className="sa-chip">Demo</span>
							<DemoExpiryChip expiresAt={business.demo_expires_at} />
						</>
					)}
					<button
						type="button"
						className="sa-btn primary"
						onClick={() => setLoginAs(true)}
						disabled={!supportOpen}
						title={supportOpen ? "Sign in as one of its users, with a reason" : "Only an active business can be supported"}
					>
						Login as…
					</button>
					<button type="button" className="sa-btn" onClick={() => edit()} disabled={!editable} title={editable ? undefined : "Restore the business to edit it"}>
						Edit details
					</button>
					{/* the modules as switches, each saved at once (no need to open the whole editor) */}
					<button type="button" className="sa-btn" onClick={() => setFeatures(true)} disabled={!editable} title={editable ? undefined : "Restore the business to change it"}>
						Features
					</button>
					<ActionMenu items={actions} />
				</div>,
			)}

			<DetailTabs tabs={TABS.map((t) => ({ id: t.id, label: t.label }))} active={tab} onChange={openTab} />

			<div role="tabpanel" className="sa-detail-panel">
				{tab === "overview" && <OverviewTab detail={detail} onChange={change} />}
				{tab === "users" && <UsersTab businessId={id} />}
				{tab === "support" && <SupportTab businessId={id} active={supportOpen} appType={business.app_type} />}
				{tab === "activity" && <BusinessActivity businessId={id} />}
			</div>

			{dialog && (
				<Modal
					title={DIALOG_TITLE[dialog]}
					onClose={() => setDialog(null)}
					foot={
						<>
							<span className="sa-foot-spacer" />
							<button type="button" className="sa-btn" onClick={() => setDialog(null)}>
								Close
							</button>
						</>
					}
				>
					<div className="sa-modal-embed">
						{dialog === "settings" && <SettingsTab businessId={id} />}
						{dialog === "billing" && <BillingTab businessId={id} currency={business.currency} />}
						{dialog === "data" && <DangerTab business={business} onDeleted={() => navigate("/")} />}
					</div>
				</Modal>
			)}
			{lifecycle && (
				<LifecycleDialog
					business={business}
					action={lifecycle}
					onClose={() => setLifecycle(null)}
					onDone={() => openTab("overview")}
				/>
			)}
			{loginAs && <LoginAsDialog businessId={id} businessName={business.name} appType={business.app_type} onClose={() => setLoginAs(false)} />}
			{features && <FeaturesDialog business={business} modules={detail.modules} onClose={() => setFeatures(false)} />}
			{demoDialog === "extend" && <ExtendDemoDialog business={business} onClose={() => setDemoDialog(null)} />}
			{rebuilding && <RebuildDialog business={{ id: business.id, name: business.name, code: business.code }} onClose={() => setRebuilding(false)} />}
			{demoDialog === "convert" && <ConvertDemoDialog business={business} onClose={() => setDemoDialog(null)} onConverted={() => undefined} />}
		</div>
	)
}

/** Next to the back button, as the kit's DetailIdentity lays it out: logo (or mark) · name · code · status · copy. The
 * Transport app signs in by email, so there is no sign-in link to open; the copy button copies the business code. */
function Identity({ business }: { business: Business }) {
	const logoUrl = useLogoUrl(business.id, business.logo_updated_at)
	const [copied, setCopied] = useState(false)
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(business.code)
			setCopied(true)
			window.setTimeout(() => setCopied(false), 1500)
		} catch {
			setCopied(false)
		}
	}
	return (
		<div className="sa-ident">
			{/* as the kit's DetailIdentity: the logo, or a square in the default brand colour */}
			{logoUrl ? <img className="sa-ident-mark" src={logoUrl} alt="" /> : <span className="sa-ident-mark" style={{ background: DEFAULT_BRAND_COLOR }} />}
			<h2>{business.name}</h2>
			<code>{business.code}</code>
			<StatusPill status={business.status} />
			{business.deletion_requested_at && <span className="sa-chip scheduled">Deletion scheduled</span>}
			<button type="button" className="sa-ident-ico" title="Copy business code" aria-label="Copy business code" onClick={() => void copy()}>
				<SuperAdminIcon name="copy" />
			</button>
			{copied && <span className="sa-ident-note">Copied</span>}
		</div>
	)
}
