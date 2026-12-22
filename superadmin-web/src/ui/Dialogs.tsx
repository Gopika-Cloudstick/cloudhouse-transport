import { useEffect, useRef, useState, type ReactNode } from "react"
import { Button, TextArea } from "./Form"
import { Alert } from "./Feedback"

/** A console dialog in the kit's markup: pinned title, scrolling body (its .modal-actions row stays pinned below). */
export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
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
			<div className={`sa-modal${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby="modal-title" ref={ref}>
				<div className="sa-modal-head">
					<h2 id="modal-title">{title}</h2>
				</div>
				<div className="sa-modal-body">{children}</div>
			</div>
		</div>
	)
}

/**
 * Asks for a reason before a change that affects a business's users. The reason is stored in the activity log.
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
		<Modal title={title} onClose={busy ? () => {} : onClose}>
			<div className="modal-message">{message}</div>
			<TextArea
				label="Reason"
				required
				value={reason}
				rows={3}
				maxLength={500}
				placeholder="This is saved in the activity log"
				onChange={(event) => setReason(event.target.value)}
				onBlur={() => setTouched(true)}
				error={touched && invalid ? `Please give a reason (at least ${minLength} characters)` : undefined}
			/>
			{error && <Alert kind="error">{error}</Alert>}
			<div className="modal-actions">
				<Button kind="secondary" onClick={onClose} disabled={busy}>
					Cancel
				</Button>
				<Button kind={danger ? "danger" : "primary"} onClick={submit} busy={busy}>
					{confirmLabel}
				</Button>
			</div>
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
					<button type="button" className="sa-btn small" onClick={copy}>
						{copied ? "Copied" : "Copy"}
					</button>
				</dd>
			</dl>
		</div>
	)
}
