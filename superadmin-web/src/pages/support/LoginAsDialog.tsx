import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import type { AppType, LoginAsResult, Member } from "../../api/types"
import { roleLabel } from "../../ui/Status"
import { launchBase, launchSrc, reachable, watchClosed } from "./launch"

/** "Login as" for support, as in the POS console (components/LoginAsModal.tsx): the business's people by name, a
 * search once the list is long, and one "Login as" button per person. What it does follows the business:
 *  - a website business: its website opens in a new tab, already signed in as that person;
 *  - a mobile business: the real app opens in a new tab, drawn as a phone, signed in as that person, with the business's real data.
 * Either way the session is read-only, ends when that tab is closed, and every use is in the activity log and on the
 * business's Support access list. Nobody reads or types a code: it goes to the
 * new tab in the address. With no address set up, or nothing answering there, it says so and no session is made. */
export function LoginAsDialog({ businessId, businessName, appType = "mobile", onClose, launchUrl }: { businessId: number; businessName?: string; appType?: AppType; onClose: () => void; launchUrl?: string }) {
	const queryClient = useQueryClient()
	const base = launchUrl ?? launchBase(appType)
	const target = appType === "web" ? "website" : "app"
	const users = useQuery({ queryKey: ["users", businessId], queryFn: () => platformApi.users(businessId) })
	const [search, setSearch] = useState("")
	const [busyId, setBusyId] = useState<number | null>(null)
	const [notice, setNotice] = useState("")
	const [launching, setLaunching] = useState(false)
	const start = useMutation({
		mutationFn: (person: Member) => platformApi.loginAs(businessId, { target_user_id: person.id, mode: "read", reason: "" }),
		onSuccess: () => {
			const refresh = () => {
				queryClient.invalidateQueries({ queryKey: ["support"] })
				queryClient.invalidateQueries({ queryKey: ["audit"] })
			}
			refresh()
			// the app or website redeems the code a moment later: refresh again so the session shows as active, not waiting
			setTimeout(refresh, 2000)
			setTimeout(refresh, 6000)
		},
		onSettled: () => setBusyId(null),
	})

	const endSession = (result: LoginAsResult) => {
		// ignore a failure: a session ends by itself after 60 minutes at most
		void Promise.resolve(platformApi.endSupportSession(result.session.id)).catch(() => undefined)
	}

	const open = async (person: Member) => {
		setNotice("")
		if (!base) {
			setNotice(`The ${target}'s address is not set up for this console. Set ${appType === "web" ? "VITE_BUSINESS_WEB_URL" : "VITE_APP_PREVIEW_URL"} and build it again.`)
			return
		}
		// the tab opens inside the click, so the browser lets it through; it is sent to the address once the code is ready.
		// The app gets a new tab each time: sending an open one to a new "#support_code" would not reload it.
		const win = window.open("about:blank", appType === "web" ? `ch-support-${businessId}` : "_blank")
		if (!win) {
			setNotice("Your browser blocked the new tab. Allow pop-ups for this console, then try again.")
			return
		}
		win.opener = null
		setBusyId(person.id)
		// checked before a code is made, so nothing is left waiting when there is nothing to open
		if (!(await reachable(base))) {
			win.close()
			setBusyId(null)
			setNotice(`The ${target} is not running at ${base}. Start it, then click "Login as" again.`)
			return
		}
		setLaunching(true)
		start.mutate(person, {
			onSuccess: (result) => {
				win.location.href = launchSrc(base, result.code, appType)
				// nothing more to show here: the website or app is open. Closing its tab ends the session.
				watchClosed(win, () => endSession(result))
				onClose()
			},
			onError: () => {
				win.close()
				setLaunching(false)
			},
		})
	}

	const people = users.data ?? []
	const query = search.trim().toLowerCase()
	// Everyone is Staff (POS puts its shop admins first; a Transport business has none), so simply by name.
	const rows = people
		.filter((p) => !query || [p.name, p.email, roleLabel(p.role)].some((value) => value?.toLowerCase().includes(query)))
		.sort((a, b) => a.name.localeCompare(b.name))
	const title = businessName ?? start.data?.session.business_name

	return (
		<div className="sa-modal-backdrop" onClick={onClose}>
			<div className="sa-modal sa-loginas" onClick={(event) => event.stopPropagation()}>
				<div className="sa-modal-head">
					<h2>Login as{title ? ` — ${title}` : ""}</h2>
				</div>
				<div className="sa-modal-body">
					{notice && <p className="sa-error">{notice}</p>}
					{launching ? (
						<p className="sa-empty">Opening the {target}…</p>
					) : (
						<>
							<p className="sa-hint">
								{appType === "web"
									? "Opens the business's website in a new tab, signed in as the person you pick, read-only, with the business's real data. "
									: "Opens the CloudHouse Transport app in a new tab, in phone view, signed in as the person you pick, read-only, with the business's real data. "}
								Every use is kept in the activity log and shown to the business.
							</p>
							{people.length > 6 && (
								<div className="sa-field sa-loginas-search">
									<input placeholder="Search by name, email or role" aria-label="Search people" value={search} onChange={(event) => setSearch(event.target.value)} autoFocus />
								</div>
							)}
							{start.isError && <p className="sa-error">{errorMessage(start.error)}</p>}
							{users.isError && <p className="sa-error">{errorMessage(users.error)}</p>}
							{users.isPending && <p className="sa-empty">Loading…</p>}
							{users.isSuccess && rows.length === 0 && <p className="sa-empty">No users found.</p>}
							{rows.length > 0 && (
								<ul className="sa-loginas-list">
									{rows.map((person) => {
										const meta = [person.email, roleLabel(person.role)].filter(Boolean).join(" · ")
										return (
											<li key={person.id} className="sa-loginas-row">
												<div className="sa-loginas-who">
													<div className="sa-loginas-name" title={person.name || person.email}>
														{person.name || person.email}
															{!person.is_active && <span className="sa-chip suspended">Deactivated</span>}
													</div>
													<div className="sa-loginas-meta" title={meta}>
														{meta}
													</div>
												</div>
												<button
													type="button"
													className="sa-btn primary"
													disabled={busyId !== null || !person.is_active}
													title={person.is_active ? `Sign in as ${person.name || person.email}` : "Deactivated"}
													onClick={() => void open(person)}
												>
													{busyId === person.id ? "Opening…" : "Login as"}
												</button>
											</li>
										)
									})}
								</ul>
							)}
						</>
					)}
				</div>
				<div className="sa-modal-foot">
					<span className="sa-foot-spacer" />
					<button type="button" className="sa-btn" onClick={onClose}>
						Close
					</button>
				</div>
			</div>
		</div>
	)
}
