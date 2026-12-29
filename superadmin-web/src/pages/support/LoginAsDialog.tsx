import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import type { AppType, LoginAsResult, Member } from "../../api/types"
import { roleLabel } from "../../ui/Status"
import { launchBase, launchSrc, reachable, watchClosed, windowFeatures } from "./launch"

function useCountdown(until: string | undefined): number {
	const [now, setNow] = useState(() => Date.now())
	useEffect(() => {
		if (!until) return
		const timer = setInterval(() => setNow(Date.now()), 1000)
		return () => clearInterval(timer)
	}, [until])
	if (!until) return 0
	return Math.max(0, Math.round((new Date(until.endsWith("Z") ? until : `${until}Z`).getTime() - now) / 1000))
}

/** The one-time code, shown once with the time left: Transport's stand-in for POS's new tab (its app runs on the phone). */
export function SupportCode({ result }: { result: LoginAsResult }) {
	const left = useCountdown(result.code_expires_at)
	const { session } = result
	return (
		<div>
			<p className="sa-hint">
				Signs in as <strong>{session.target_name}</strong> ({session.target_email} · {roleLabel(session.target_role)}),{" "}
				{session.mode === "write" ? "with permission to change data" : "read-only"}. In the CloudHouse Transport app, tap <strong>Support sign-in</strong> and enter:
			</p>
			<div className="support-code" aria-label="One-time code">
				{result.code}
			</div>
			<p className="sa-hint" role="timer">
				{left > 0 ? `The code works once, for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} more.` : "The code has expired. Pick the person again for a new one."} The
				session then lasts at most 60 minutes. This code is not shown again.
			</p>
		</div>
	)
}

/** "Login as" for support, as in the POS console (components/LoginAsModal.tsx): the business's people by name, a
 * search once the list is long, and one "Login as" button per person. POS then opens the shop in a new tab already
 * signed in; Transport's app runs on the phone, so the same click gives a one-time code to enter there. The session is
 * read-only, and every use is in the activity log and on the business's Support access list. */
/** "Login as" for support, as in the POS console (components/LoginAsModal.tsx): the business's people by name, a
 * search once the list is long, and one "Login as" button per person. What it does follows the business:
 *  - a website business: its website opens in a new tab, already signed in as that person;
 *  - a mobile business: the real app opens in its own phone-sized window, signed in as that person, with the business's real data.
 * Either way the session is read-only, ends when that window is closed, and every use is in the activity log and on the
 * business's Support access list. Without an address to open (not set up, popup blocked, app not running) the same click
 * gives a one-time code to enter in the app, as before. */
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
			if (base) {
				setTimeout(refresh, 2000)
				setTimeout(refresh, 6000)
			}
		},
		onSettled: () => setBusyId(null),
	})

	const endSession = (result: LoginAsResult) => {
		// ignore a failure: a session ends by itself after 60 minutes at most
		void Promise.resolve(platformApi.endSupportSession(result.session.id)).catch(() => undefined)
	}

	const open = (person: Member) => {
		setBusyId(person.id)
		setNotice("")
		// the window opens inside the click, so the browser lets it through; it is sent to the address once the code is ready
		let win: Window | null = null
		if (base) {
			win = window.open("about:blank", `ch-support-${businessId}`, windowFeatures(appType))
			if (win) {
				win.opener = null
				setLaunching(true)
			} else setNotice("Your browser blocked the new window. Allow pop-ups for this console, then try again.")
		}
		start.mutate(person, {
			onSuccess: async (result) => {
				if (!win || !base) return
				if (!(await reachable(base))) {
					win.close()
					setLaunching(false)
					setNotice(`The ${target} is not running at ${base}, so it could not be opened. Use the one-time code below instead.`)
					return
				}
				win.location.href = launchSrc(base, result.code, appType)
				// nothing more to show here: the website or app is open. Closing its window ends the session.
				watchClosed(win, () => endSession(result))
				onClose()
			},
			onError: () => {
				win?.close()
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
					{notice && start.data && <p className="sa-error">{notice}</p>}
					{start.data && launching ? (
						<p className="sa-empty">Opening the {target}…</p>
					) : start.data ? (
						<SupportCode result={start.data} />
					) : (
						<>
							<p className="sa-hint">
								{base
										? appType === "web"
											? "Opens the business's website in a new tab, signed in as the person you pick, read-only, with the business's real data. "
											: "Opens the CloudHouse Transport app in its own window, signed in as the person you pick, read-only, with the business's real data. "
										: "Gives a one-time code that signs the CloudHouse Transport app in as the person you pick, read-only, for support and debugging. "}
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
													onClick={() => open(person)}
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
