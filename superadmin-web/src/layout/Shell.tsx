import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link, matchPath, Outlet, useLocation, useNavigate, useOutletContext } from "react-router-dom"
import logo from "../assets/transport-logo.png"
import { platformApi } from "../api/platform"
import { useSession } from "../auth/session"
import { SuperAdminIcon } from "../kit/components/SuperAdminIcon"
import type { IconName } from "../kit/types/dashboard-types"
import { SupportBanner } from "../pages/support/SupportSessions"
import { BusinessWizard, type DemoStart, type WizardStep } from "../pages/business/BusinessWizard"
import type { BusinessDetail } from "../api/types"

// --- Outlet context: what every console page can reach ---

export interface ShellContext {
	/** Where a business page puts its back / identity / actions toolbar: above the page, in place of the summary cards. */
	detailBar: HTMLDivElement | null
	/** Opens the create / edit business wizard (null creates), on a step. onSaved hears the edit's message; demo creates a
	 * demo business with this period and code (both editable in the form). */
	openWizard: (detail: BusinessDetail | null, openAt?: WizardStep, onSaved?: (message: string) => void, demo?: DemoStart) => void
}

const NO_SHELL: ShellContext = { detailBar: null, openWizard: () => undefined }
export const useShell = () => useOutletContext<ShellContext | undefined>() ?? NO_SHELL

// --- Navigation ---

interface NavEntry {
	to: string
	label: string
	icon: IconName
	title: string
	subtitle: string
	billing?: boolean
}

// Grouped like every CloudHouse console: a short uppercase label over a few icon-led rows.
const NAV: { group: string; items: NavEntry[] }[] = [
	{
		group: "Main Navigation",
		items: [
			{ to: "/", label: "Businesses", icon: "building", title: "Businesses", subtitle: "Every transport business on the platform, and what each can use." },
			{ to: "/plans", label: "Plans & Tiers", icon: "layers", title: "Plans & Tiers", subtitle: "What a business pays: price, cycle, user limit and modules.", billing: true },
		],
	},
	{
		group: "Audit",
		items: [{ to: "/activity", label: "Audit Log", icon: "clipboard", title: "Audit Log", subtitle: "Every console action, who took it and why. Entries cannot be edited or deleted." }],
	},
]

const ACCOUNT: NavEntry = { to: "/account", label: "My Account", icon: "user", title: "My Account", subtitle: "Your console sign-in and password." }
const DETAIL: NavEntry = { to: "/businesses/:id", label: "Business", icon: "building", title: "Business", subtitle: "One business: its users, settings, modules, support access and data." }

function currentEntry(pathname: string): NavEntry {
	if (matchPath("/businesses/:id", pathname)) return DETAIL
	if (pathname.startsWith("/account")) return ACCOUNT
	const entries = NAV.flatMap((group) => group.items)
	return entries.find((entry) => entry.to !== "/" && pathname.startsWith(entry.to)) ?? entries[0]
}

// --- Main component ---

/** The console frame, the same as the other CloudHouse super admins: a white sidebar with the CloudHouse mark, a top bar
 * naming the open page, four summary cards, then the page itself. */
export function Shell() {
	const { admin, signOut, features } = useSession()
	const navigate = useNavigate()
	const pathname = useLocation().pathname
	const [detailBar, setDetailBar] = useState<HTMLDivElement | null>(null)
	const current = currentEntry(pathname)
	const onDetail = current === DETAIL
	const showCards = !onDetail && current !== ACCOUNT
	const [wizard, setWizard] = useState<{ detail: BusinessDetail | null; openAt: WizardStep; onSaved?: ((message: string) => void) | undefined; demo?: DemoStart | undefined } | null>(null)
	const context: ShellContext = { detailBar, openWizard: (detail, openAt = "profile", onSaved, demo) => setWizard({ detail, openAt, onSaved, demo }) }

	const overview = useQuery({ queryKey: ["dashboard"], queryFn: platformApi.dashboard, enabled: showCards })
	const plans = useQuery({ queryKey: ["plans"], queryFn: platformApi.plans, enabled: showCards && features.billing })
	const counts = overview.data

	const card = (icon: IconName, tone: string, value: number | undefined, label: string) => (
		<div className="sa-card">
			<span className={`sa-card-icon ${tone}`}>
				<SuperAdminIcon name={icon} />
			</span>
			<div>
				<div className="sa-card-value">{value ?? "—"}</div>
				<div className="sa-card-label">{label}</div>
			</div>
		</div>
	)

	return (
		<div className="sa-shell sa-vars">
			<aside className="sa-side">
				<div className="sa-side-brand">
					<img className="transport-logo" src={logo} alt="CloudHouse Transport" draggable={false} />
					<span className="sa-wordmark">
						<b>CloudHouse</b>
						<span>Superadmin Console</span>
					</span>
				</div>

				<nav className="sa-nav" aria-label="Main">
					{NAV.map((group) => (
						<div className="sa-nav-group" key={group.group}>
							<p className="sa-nav-label">{group.group}</p>
							{group.items
								.filter((item) => !item.billing || features.billing)
								.map((item) => (
									<button
										key={item.label}
										type="button"
										className={`sa-nav-item${current === item ? " active" : ""}`}
										aria-current={current === item ? "page" : undefined}
										onClick={() => navigate(item.to)}
									>
										<SuperAdminIcon name={item.icon} />
										{item.label}
									</button>
								))}
						</div>
					))}
					<div className="sa-nav-group">
						<p className="sa-nav-label">Quick Actions</p>
						<button type="button" className="sa-nav-item" onClick={() => setWizard({ detail: null, openAt: "profile" })}>
							<SuperAdminIcon name="building" />
							New Business
						</button>
					</div>
				</nav>

				<div className="sa-side-foot">CloudHouse Technologies</div>
			</aside>

			<div className="sa-main">
				<header className="sa-topbar">
					<div className="sa-topbar-head">
						<h1>{current.title}</h1>
						<p>{current.subtitle}</p>
					</div>
					<div className="sa-topbar-right">
						{/* Presentational, as in the other CloudHouse consoles: there is no notification feed or dark theme. */}
						<button className="sa-icon-btn" type="button" disabled aria-hidden="true" tabIndex={-1}>
							<SuperAdminIcon name="bell" />
						</button>
						<button className="sa-icon-btn" type="button" disabled aria-hidden="true" tabIndex={-1}>
							<SuperAdminIcon name="sun" />
						</button>
						<Link to="/account" className="sa-topbar-user" title="My account">
							<span className="sa-avatar">
								<SuperAdminIcon name="user" />
							</span>
							{admin && <span className="sa-topbar-name">{admin.email}</span>}
						</Link>
						<button type="button" className="sa-btn" onClick={() => signOut()}>
							Sign out
						</button>
					</div>
				</header>

				<SupportBanner />

				{onDetail && <div ref={setDetailBar} className="sa-detail-bar" />}

				{showCards && (
					<div className="sa-cards">
						{card("building", "violet", counts?.businesses.total, "Businesses")}
						{card("building", "green", counts?.businesses.by_status.active, "Active")}
						{card("building", "amber", counts?.businesses.by_status.suspended, "Suspended")}
						{features.billing ? card("layers", "blue", plans.data?.length, "Plans") : card("user", "blue", counts?.totals.active_users, "Active users")}
					</div>
				)}

				<div className="sa-content">
					<Outlet context={context} />
				</div>
			</div>

			{wizard && (
				<BusinessWizard
					detail={wizard.detail}
					openAt={wizard.openAt}
					onClose={() => setWizard(null)}
					{...(wizard.onSaved ? { onSaved: wizard.onSaved } : {})}
					{...(wizard.demo ? { demo: wizard.demo } : {})}
					onOpenBusiness={(id) => {
						setWizard(null)
						navigate(`/businesses/${id}`)
					}}
				/>
			)}
		</div>
	)
}
