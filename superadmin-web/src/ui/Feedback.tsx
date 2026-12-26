import type { ReactNode } from "react"

// Loading, empty and error states as the POS console draws them (its SaEmpty and .sa-error): one muted line, centred.

export function Loading({ label = "Loading" }: { label?: string }) {
	return (
		<p className="sa-empty" role="status" aria-live="polite">
			{label}…
		</p>
	)
}

/** A message in POS's patterns (no filled alert boxes): an error is the kit's red .sa-error text, a warning the kit's
 * red-tinted .sa-modal-note.danger, and information the plain .sa-modal-note. */
export function Alert({ kind, children, onClose }: { kind: "error" | "success" | "info" | "warning"; children: ReactNode; onClose?: () => void }) {
	const close = onClose && (
		<>
			{" "}
			<button type="button" className="sa-link-btn" aria-label="Dismiss" onClick={onClose}>
				Dismiss
			</button>
		</>
	)
	if (kind === "error") {
		return (
			<p className="sa-error" role="alert">
				{children}
				{close}
			</p>
		)
	}
	return (
		<div className={kind === "warning" ? "sa-modal-note danger" : "sa-modal-note"} role="status">
			{children}
			{close}
		</div>
	)
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
	return (
		<div className="sa-empty" role="alert">
			<p className="sa-error">{message}</p>
			{onRetry && (
				<button type="button" className="sa-btn" style={{ marginTop: 10 }} onClick={onRetry}>
					Try again
				</button>
			)}
		</div>
	)
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
	return (
		<div className="sa-empty">
			<p>{title}</p>
			{children && <p style={{ marginTop: 4 }}>{children}</p>}
		</div>
	)
}
