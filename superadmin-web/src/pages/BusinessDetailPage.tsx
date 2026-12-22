import { useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { useQuery } from "@tanstack/react-query"
import { useNavigate, useParams, useSearchParams } from "react-router-dom"
import { platformApi } from "../api/platform"
import { errorMessage } from "../api/client"
import { ActionMenu, type ActionItem } from "../kit/components/ActionMenu"
import { BackButton } from "../kit/components/BackButton"
import { BusinessMark } from "../kit/components/BusinessMark"
import { DetailTabs } from "../kit/components/DetailTabs"
import { useShell } from "../layout/Shell"
import { ErrorState, Loading } from "../ui/Feedback"
import { StatusPill } from "../ui/Status"
import { LIFECYCLE, LifecycleDialog, OverviewTab, lifecycleActions, type LifecycleAction } from "./business/OverviewTab"
import { UsersTab } from "./business/UsersTab"
import { SettingsTab } from "./business/SettingsTab"
import { LocaleTab } from "./business/LocaleTab"
import { BrandingTab } from "./business/BrandingTab"
import { ModulesTab } from "./business/ModulesTab"
import { ActivityTable } from "./ActivityPage"
import { SupportTab } from "./support/SupportSessions"
import { LoginAsDialog } from "./support/LoginAsDialog"
import { DangerTab } from "./business/DangerTab"
import { BillingTab } from "./billing/BillingTab"
import { useSession } from "../auth/session"

const TABS = [
	{ key: "overview", label: "Overview" },
	{ key: "users", label: "Users" },
	{ key: "settings", label: "Settings & invoice" },
	{ key: "locale", label: "Locale" },
	{ key: "branding", label: "Branding" },
	{ key: "modules", label: "Modules" },
	{ key: "support", label: "Support access" },
	{ key: "billing", label: "Billing" },
	{ key: "activity", label: "Activity log" },
	{ key: "danger", label: "Export & deletion" },
] as const

type TabKey = (typeof TABS)[number]["key"]

/** One business, opened from its row on the Businesses page, on the layout of the other CloudHouse consoles: a toolbar
 * (back · identity · Login as… · Actions) in the frame's detail bar, then the tabs. */
export function BusinessDetailPage() {
	const id = Number(useParams().id)
	const navigate = useNavigate()
	const { detailBar } = useShell()
	const [params, setParams] = useSearchParams()
	const { features } = useSession()
	const [lifecycle, setLifecycle] = useState<LifecycleAction | null>(null)
	const [loginAs, setLoginAs] = useState(false)
	const [notice, setNotice] = useState("")
	// the Billing tab exists only while the API has the optional billing pack on
	const tabs = TABS.filter((t) => t.key !== "billing" || features.billing)
	const tab = (tabs.find((t) => t.key === params.get("tab"))?.key ?? "overview") as TabKey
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

	const { business } = query.data
	const supportOpen = business.status === "active" && !business.deletion_requested_at
	const actions: ActionItem[] = [
		...lifecycleActions(business.status).map((action) => ({
			label: LIFECYCLE[action].label,
			onClick: () => setLifecycle(action),
			tone: LIFECYCLE[action].danger ? ("danger" as const) : undefined,
		})),
		{ label: "Export & deletion", onClick: () => openTab("danger"), divider: true },
	]

	return (
		<div className="sa-detail">
			{placeToolbar(
				<div className="sa-toolbar sa-detail-toolbar">
					{backButton}
					<div className="sa-ident">
						<BusinessMark name={business.name} />
						<h2>{business.name}</h2>
						<code>{business.code}</code>
						<StatusPill status={business.status} />
						{business.deletion_requested_at && <span className="sa-chip scheduled">Deletion scheduled</span>}
					</div>
					<span className="sa-foot-spacer" />
					<button
						type="button"
						className="sa-btn primary"
						onClick={() => setLoginAs(true)}
						disabled={!supportOpen}
						title={supportOpen ? "Sign in as one of its users, with a reason" : "Only an active business can be supported"}
					>
						Login as…
					</button>
					<ActionMenu items={actions} />
				</div>,
			)}

			<DetailTabs tabs={tabs.map((t) => ({ id: t.key, label: t.label }))} active={tab} onChange={openTab} />

			<div role="tabpanel" className="sa-detail-panel">
				{tab === "overview" && <OverviewTab detail={query.data} notice={notice} onNotice={setNotice} />}
				{tab === "users" && <UsersTab businessId={id} />}
				{tab === "settings" && <SettingsTab businessId={id} />}
				{tab === "locale" && <LocaleTab detail={query.data} />}
				{tab === "branding" && <BrandingTab business={business} />}
				{tab === "modules" && <ModulesTab businessId={id} />}
				{tab === "support" && <SupportTab businessId={id} active={supportOpen} />}
				{tab === "danger" && <DangerTab business={business} />}
				{tab === "billing" && <BillingTab businessId={id} />}
				{tab === "activity" && (
					<section className="card">
						<ActivityTable businessId={id} />
					</section>
				)}
			</div>

			{lifecycle && (
				<LifecycleDialog
					business={business}
					action={lifecycle}
					onClose={() => setLifecycle(null)}
					onDone={(message) => {
						setNotice(message)
						openTab("overview")
					}}
				/>
			)}
			{loginAs && <LoginAsDialog businessId={id} onClose={() => setLoginAs(false)} />}
		</div>
	)
}
