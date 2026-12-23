import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useRef, useState } from "react"
import { errorMessage } from "../../api/client"
import { platformApi } from "../../api/platform"
import type { RebuildResult, RebuildTarget } from "../../api/types"
import { OS_ICON } from "../../kit/common/desktopOs"
import { ConsoleModal, ModalFoot } from "../../kit/components/ConsoleModal"
import { DevToolsPinModal, type DevToolsPinAdapter } from "../../kit/components/DevToolsPinModal"
import { ReasonField } from "../../kit/components/ReasonField"
import "../../kit/styles/desktop.css"
import { toast } from "../../ui/toast"

/* The Businesses toolbar's "DevTools PIN" and "Rebuild all", in POS's windows, wired to what they do in Transport. */

/** "DevTools PIN": the platform-wide PIN the Transport app asks for before its Developer tools open (POS's rule: exactly
 * 6 digits, no reason recorded). */
export function DevtoolsPinDialog({ onClose }: { onClose: () => void }) {
	const queryClient = useQueryClient()
	const pin = useMemo<DevToolsPinAdapter>(
		() => ({
			load: async () => {
				const current = await platformApi.devtoolsPin()
				return { pin: current.pin, isSet: current.pin !== "", updatedAt: current.updated_at }
			},
			save: async (value: string) => {
				try {
					const saved = await platformApi.saveDevtoolsPin(value)
					queryClient.invalidateQueries({ queryKey: ["audit"] })
					return saved
				} catch (failure) {
					throw new Error(errorMessage(failure))
				}
			},
			pattern: /^\d{6}$/,
			rule: "6 digits",
			maxLength: 6,
			needsReason: false,
		}),
		[queryClient],
	)
	return <DevToolsPinModal pin={pin} onClose={onClose} />
}

type JobState = "queued" | "run" | "done" | "failed" | "cancelled"

interface Job {
	target: RebuildTarget
	state: JobState
	startedAt?: number
	endedAt?: number
	result?: RebuildResult
	error?: string
}

// A Transport rebuild has three real steps: waiting its turn, re-deriving on the server, finished.
const STEPS = ["Queued", "Rebuilding", "Done"] as const

const CHECK = (
	<svg viewBox="0 0 10 10" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<path d="M2 5.2 4.1 7.2 8 3" />
	</svg>
)
const CROSS = (
	<svg viewBox="0 0 10 10" fill="none" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
		<path d="M3 3l4 4M7 3 3 7" />
	</svg>
)

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

function seconds(job: Job, now: number) {
	if (!job.startedAt) return ""
	const s = Math.max(0, ((job.endedAt ?? now) - job.startedAt) / 1000)
	return s < 10 ? `${s.toFixed(1)}s` : `${Math.round(s)}s`
}

function outcome(result: RebuildResult) {
	const checked = `${plural(result.invoices, "invoice")} and ${plural(result.payments, "payment")} checked`
	return result.fixed ? `${checked}; ${plural(result.fixed, "invoice")} mended.` : `${checked}; every figure was already right.`
}

/**
 * "Rebuild" in POS's window: the form (what happens, the reason), then one card per business with its progress, under
 * one overall bar. In Transport a rebuild re-derives each business's invoice paid amounts and statuses from its own
 * payments; the businesses run one after another, and a queued one can be cancelled. Without `business`, every business
 * is rebuilt ("Rebuild all").
 */
export function RebuildDialog({ business, onClose }: { business?: RebuildTarget | undefined; onClose: () => void }) {
	const queryClient = useQueryClient()
	const [reason, setReason] = useState("")
	const [jobs, setJobs] = useState<Job[] | null>(null)
	const [starting, setStarting] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [now, setNow] = useState(() => Date.now())
	const cancelled = useRef(new Set<number>())
	const closed = useRef(false)
	const running = !!jobs && jobs.some((j) => j.state === "queued" || j.state === "run")

	useEffect(() => {
		if (!running) return
		const t = setInterval(() => setNow(Date.now()), 250)
		return () => clearInterval(t)
	}, [running])
	// Set on every mount, not only at creation: React's StrictMode mounts, unmounts and mounts again, and a flag left
	// true by that first unmount stopped every rebuild before its first business (stuck on "Queued").
	useEffect(() => {
		closed.current = false
		return () => {
			closed.current = true
		}
	}, [])

	const update = (id: number, change: Partial<Job>) => setJobs((cur) => (cur ?? []).map((j) => (j.target.id === id ? { ...j, ...change } : j)))

	async function runOne(target: RebuildTarget, why: string) {
		update(target.id, { state: "run", startedAt: Date.now(), endedAt: undefined, error: undefined })
		try {
			const result = await platformApi.rebuildBusiness(target.id, why)
			update(target.id, { state: "done", endedAt: Date.now(), result })
			return result
		} catch (failure) {
			update(target.id, { state: "failed", endedAt: Date.now(), error: errorMessage(failure) })
			return null
		}
	}

	async function runAll(targets: RebuildTarget[], why: string) {
		let fixed = 0
		let done = 0
		let failed = 0
		for (const target of targets) {
			if (closed.current) return
			if (cancelled.current.has(target.id)) continue
			const result = await runOne(target, why)
			if (result) {
				done++
				fixed += result.fixed
			} else failed++
		}
		for (const key of [["businesses"], ["audit"], ["dashboard"]]) queryClient.invalidateQueries({ queryKey: key })
		if (closed.current || done + failed === 0) return
		const summary = `Rebuild finished: ${plural(done, "business")} rebuilt, ${plural(fixed, "invoice")} mended`
		if (failed) toast.error(`${summary}, ${failed} failed`)
		else toast.success(summary)
	}

	async function start() {
		setError(null)
		setStarting(true)
		try {
			const targets = business ? [business] : await platformApi.rebuildTargets()
			if (targets.length === 0) {
				setError("There are no businesses to rebuild.")
				return
			}
			cancelled.current.clear()
			setJobs(targets.map((target) => ({ target, state: "queued" })))
			void runAll(targets, reason.trim())
		} catch (failure) {
			setError(errorMessage(failure))
		} finally {
			setStarting(false)
		}
	}

	function cancel(job: Job) {
		cancelled.current.add(job.target.id)
		update(job.target.id, { state: "cancelled" })
	}

	async function retry(job: Job) {
		const result = await runOne(job.target, reason.trim())
		queryClient.invalidateQueries({ queryKey: ["audit"] })
		if (result) toast.success(`${job.target.name}: rebuilt, ${plural(result.fixed, "invoice")} mended`)
	}

	const title = business ? `Rebuild — ${business.name}` : "Rebuild — all businesses"

	if (!jobs) {
		return (
			<ConsoleModal
				title={title}
				wide
				onClose={onClose}
				onSubmit={() => void start()}
				foot={<ModalFoot onCancel={onClose} label={starting ? "Starting…" : "Start rebuild"} pending={starting} />}
			>
				<div className="sa-modal-body">
					<p className="sa-modal-note">
						{business ? "This business's" : "Every business's"} invoices are checked against their recorded payments: the paid amount is added up
						again from the payments, and the status (unpaid, partial or paid) follows from it. Cancelled and closed invoices keep their status.
						Figures that are already right are not changed.
					</p>
					<ReasonField value={reason} onChange={setReason} required={false} />
					{error && (
						<p className="sa-error" role="alert">
							{error}
						</p>
					)}
				</div>
			</ConsoleModal>
		)
	}

	const finished = jobs.filter((j) => j.state !== "queued" && j.state !== "run").length
	const ready = jobs.filter((j) => j.state === "done").length
	const failed = jobs.filter((j) => j.state === "failed").length
	const percentOf = (j: Job) => (j.state === "queued" ? 0 : j.state === "run" ? 50 : 100)
	const overall = jobs.reduce((sum, j) => sum + percentOf(j), 0) / jobs.length
	const word = jobs.length === 1 ? "business" : "businesses"
	const summary = running
		? `Rebuilding ${jobs.length} ${word}…`
		: failed || ready < jobs.length
			? `${ready} of ${jobs.length} rebuilt${failed ? `, ${failed} failed` : ""}`
			: `All ${jobs.length} ${word} rebuilt`

	return (
		<ConsoleModal
			title={title}
			wide
			onClose={onClose}
			head={<p className="sa-rb-sub">{running ? "Keep this window open: closing it stops the businesses still queued." : "Finished."}</p>}
			foot={
				<>
					<span className="sa-foot-spacer" />
					<button type="button" className="sa-btn primary" onClick={onClose}>
						Close
					</button>
				</>
			}
		>
			<div className="sa-modal-body">
				<div className="sa-rb">
					<div className="sa-rb-summary">
						<div className="sa-rb-summary-top">
							<strong>{summary}</strong>
							<span>
								{finished} of {jobs.length} finished
							</span>
						</div>
						<div className="sa-rb-bar">
							<i style={{ width: `${overall}%` }} />
						</div>
					</div>

					{jobs.map((j) => {
						const stage = j.state === "queued" || j.state === "cancelled" ? 0 : j.state === "run" || j.state === "failed" ? 1 : 2
						const cardState = j.state === "queued" ? "run" : j.state
						const stateLabel = j.state === "queued" ? "Queued" : j.state === "run" ? "Rebuilding…" : j.state === "done" ? "Rebuilt" : j.state === "failed" ? "Failed" : "Cancelled"
						const pct = percentOf(j)
						return (
							<div key={j.target.id} className={`sa-rb-job ${cardState}`}>
								<div className="sa-rb-job-top">
									<div className="sa-rb-os">{OS_ICON.content}</div>
									<div className="sa-rb-who">
										<b>{j.target.name}</b>
										<span>
											<span className="sa-rb-code">{j.target.code}</span>
											{j.startedAt ? ` · ${seconds(j, now)}` : ""}
										</span>
									</div>
									<span className={`sa-rb-state ${cardState}`}>{stateLabel}</span>
								</div>

								<div className="sa-rb-track">
									<div className="sa-rb-pct">
										<span>{j.state === "queued" ? "Waiting its turn" : j.state === "run" ? "Re-deriving invoice figures" : j.state === "cancelled" ? "Not rebuilt" : j.state === "done" ? `Finished in ${seconds(j, now)}` : `Stopped after ${seconds(j, now)}`}</span>
										<span>{pct}%</span>
									</div>
									<div className="sa-rb-bar">
										<i style={{ width: `${pct}%` }} />
									</div>
								</div>

								<ol className="sa-rb-steps" aria-label="Rebuild steps" style={{ gridTemplateColumns: `repeat(${STEPS.length}, minmax(0, 1fr))` }}>
									{STEPS.map((s, i) => {
										const cls = j.state === "done" || i < stage ? "past" : i === stage && j.state !== "cancelled" ? "now" : ""
										const mark = j.state === "failed" && i === stage ? CROSS : cls === "past" ? CHECK : null
										return (
											<li key={s} className={cls}>
												<div className="sa-rb-dot">{mark}</div>
												<span>{s}</span>
											</li>
										)
									})}
								</ol>

								{j.state === "failed" && <div className="sa-rb-msg bad">The rebuild stopped and nothing was changed ({j.error}).</div>}
								{j.state === "done" && j.result && <div className="sa-rb-msg ok">{outcome(j.result)}</div>}

								{(j.state === "queued" || j.state === "failed") && (
									<div className="sa-rb-actions">
										{j.state === "queued" && (
											<button type="button" className="sa-btn danger" onClick={() => cancel(j)}>
												Cancel
											</button>
										)}
										{j.state === "failed" && !running && (
											<button type="button" className="sa-btn" onClick={() => void retry(j)}>
												Retry
											</button>
										)}
									</div>
								)}
							</div>
						)
					})}
				</div>
			</div>
		</ConsoleModal>
	)
}
