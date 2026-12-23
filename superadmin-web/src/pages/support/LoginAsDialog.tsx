import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import type { LoginAsResult, Member } from "../../api/types"
import { roleLabel } from "../../ui/Status"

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
export function LoginAsDialog({ businessId, businessName, onClose }: { businessId: number; businessName?: string; onClose: () => void }) {
	const queryClient = useQueryClient()
	const users = useQuery({ queryKey: ["users", businessId], queryFn: () => platformApi.users(businessId) })
	const [search, setSearch] = useState("")
	const [busyId, setBusyId] = useState<number | null>(null)
	const start = useMutation({
		mutationFn: (person: Member) => platformApi.loginAs(businessId, { target_user_id: person.id, mode: "read", reason: "" }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["support"] })
			queryClient.invalidateQueries({ queryKey: ["audit"] })
		},
		onSettled: () => setBusyId(null),
	})
	const open = (person: Member) => {
		setBusyId(person.id)
		start.mutate(person)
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
					{start.data ? (
						<SupportCode result={start.data} />
					) : (
						<>
							<p className="sa-hint">
								Gives a one-time code that signs the CloudHouse Transport app in as the person you pick, read-only, for support and debugging. They stay
								signed in, and every use is kept in the activity log and shown to the business.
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
