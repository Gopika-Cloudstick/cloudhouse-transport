import type { ReactNode } from "react"

export function Loading({ label = "Loading" }: { label?: string }) {
	return (
		<div className="loading" role="status" aria-live="polite">
			<span className="spinner" aria-hidden="true" />
			<span>{label}…</span>
		</div>
	)
}

export function Alert({ kind, children, onClose }: { kind: "error" | "success" | "info" | "warning"; children: ReactNode; onClose?: () => void }) {
	return (
		<div className={`alert alert-${kind}`} role={kind === "error" ? "alert" : "status"}>
			<div>{children}</div>
			{onClose && (
				<button type="button" className="alert-close" aria-label="Dismiss" onClick={onClose}>
					×
				</button>
			)}
		</div>
	)
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
	return (
		<div className="state state-error" role="alert">
			<p>{message}</p>
			{onRetry && (
				<button type="button" className="sa-btn" onClick={onRetry}>
					Try again
				</button>
			)}
		</div>
	)
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
	return (
		<div className="state state-empty">
			<p className="state-title">{title}</p>
			{children && <div className="state-body">{children}</div>}
		</div>
	)
}
