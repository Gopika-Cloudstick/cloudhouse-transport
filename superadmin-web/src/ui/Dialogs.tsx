import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import { autoGrow } from "../kit/common/autoGrow"
import { Alert } from "./Feedback"

/** A console dialog in the kit's markup: pinned title, scrolling body, and the foot (Cancel · action) pinned below. */
export function Modal({
	title,
	children,
	onClose,
	wide,
	foot,
	className,
}: {
	title: string
	children: ReactNode
	onClose: () => void
	wide?: boolean
	foot?: ReactNode
	/** an extra kit class on the dialog, for example sa-loginas */
	className?: string
}) {
	const ref = useRef<HTMLDivElement>(null)
	// the latest onClose, so a parent re-rendering (polling) neither re-binds the key nor moves the focus
	const close = useRef(onClose)
	close.current = onClose
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => event.key === "Escape" && close.current()
		document.addEventListener("keydown", onKey)
		ref.current?.querySelector<HTMLElement>("textarea, input, select, button")?.focus()
		return () => document.removeEventListener("keydown", onKey)
	}, [])
	return (
		<div className="sa-modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && close.current()}>
			<div className={`sa-modal${wide ? " wide" : ""}${className ? ` ${className}` : ""}`} role="dialog" aria-modal="true" aria-labelledby="modal-title" ref={ref}>
				<div className="sa-modal-head">
					<h2 id="modal-title">{title}</h2>
				</div>
				<div className="sa-modal-body">{children}</div>
				{foot && <div className="sa-modal-foot">{foot}</div>}
			</div>
		</div>
	)
}

/** The kit's reason box (kit/components/ReasonField: same label, hint and order), with its label tied to the box. */
export function ReasonBox({ value, onChange, onBlur, error }: { value: string; onChange: (value: string) => void; onBlur?: () => void; error?: string | undefined }) {
	const id = useId()
	return (
		<div className={error ? "sa-field has-err" : "sa-field"}>
			<label htmlFor={id}>Reason (required — recorded in the audit log)</label>
			<textarea
				id={id}
				value={value}
				rows={2}
				maxLength={500}
				aria-invalid={!!error}
				onChange={(event) => {
					onChange(event.target.value)
					autoGrow(event.target)
				}}
				onBlur={onBlur}
			/>
			{error && <span className="sa-error">{error}</span>}
			<span className="sa-hint">Suspending, archiving or removing access always records why.</span>
		</div>
	)
}

/**
 * Asks for a reason before a change that affects a business's users, as the POS console's ReasonModal: a note, the
 * reason box and a Cancel / action footer. The reason is stored in the activity log.
 */
export function ConfirmWithReason({
	title,
	message,
	confirmLabel,
	danger,
	minLength = 5,
	onConfirm,
	onClose,
}: {
	title: string
	message: ReactNode
	confirmLabel: string
	danger?: boolean
	minLength?: number
	onConfirm: (reason: string) => Promise<unknown>
	onClose: () => void
}) {
	const [reason, setReason] = useState("")
	const [touched, setTouched] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState("")
	const trimmed = reason.trim()
	const invalid = trimmed.length < minLength
	const submit = async () => {
		setTouched(true)
		if (invalid) return
		setBusy(true)
		setError("")
		try {
			await onConfirm(trimmed)
			onClose()
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err))
			setBusy(false)
		}
	}
	return (
		<Modal
			title={title}
			onClose={busy ? () => {} : onClose}
			foot={
				<>
					<span className="sa-foot-spacer" />
					<button type="button" className="sa-btn" onClick={onClose} disabled={busy}>
						Cancel
					</button>
					<button type="button" className={`sa-btn ${danger ? "danger" : "primary"}`} onClick={submit} disabled={busy} aria-busy={busy}>
						{busy ? "Working…" : confirmLabel}
					</button>
				</>
			}
		>
			<div className={`sa-modal-note${danger ? " danger" : ""}`}>{message}</div>
			<ReasonBox value={reason} onChange={setReason} onBlur={() => setTouched(true)} error={touched && invalid ? `Please give a reason (at least ${minLength} characters)` : undefined} />
			{error && <Alert kind="error">{error}</Alert>}
		</Modal>
	)
}

/** A plain confirmation (no reason is recorded), drawn like the POS console's dialogs: a note, then Cancel and the
 * action in the footer. Never the browser's own confirm(). */
export function ConfirmDialog({
	title,
	message,
	confirmLabel,
	danger,
	onConfirm,
	onClose,
}: {
	title: string
	message: ReactNode
	confirmLabel: string
	danger?: boolean
	onConfirm: () => Promise<unknown>
	onClose: () => void
}) {
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState("")
	const submit = async () => {
		setBusy(true)
		setError("")
		try {
			await onConfirm()
			onClose()
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err))
			setBusy(false)
		}
	}
	return (
		<Modal
			title={title}
			onClose={busy ? () => {} : onClose}
			foot={
				<>
					<span className="sa-foot-spacer" />
					<button type="button" className="sa-btn" onClick={onClose} disabled={busy}>
						Cancel
					</button>
					<button type="button" className={`sa-btn ${danger ? "danger" : "primary"}`} onClick={submit} disabled={busy} aria-busy={busy}>
						{busy ? "Working…" : confirmLabel}
					</button>
				</>
			}
		>
			<div className={`sa-modal-note${danger ? " danger" : ""}`}>{message}</div>
			{error && <Alert kind="error">{error}</Alert>}
		</Modal>
	)
}

/** Shows a generated password once, with a copy button. It cannot be shown again after closing. */
export function OneTimePassword({ email, password }: { email: string; password: string }) {
	const [copied, setCopied] = useState(false)
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(password)
			setCopied(true)
		} catch {
			setCopied(false)
		}
	}
	return (
		<div className="one-time">
			<p>
				Give these sign-in details to the user. <strong>The password is shown only once</strong>; they can change it in the app under Settings.
			</p>
			<dl>
				<dt>Email</dt>
				<dd>{email}</dd>
				<dt>Password</dt>
				<dd>
					<code data-testid="one-time-password">{password}</code>
					<button type="button" className="sa-btn" onClick={copy}>
						{copied ? "Copied" : "Copy"}
					</button>
				</dd>
			</dl>
		</div>
	)
}
