export interface ConfirmOptions {
	title?: string
	message: string
	confirmLabel?: string
	cancelLabel?: string
	/** Styles the confirm button as a destructive action. */
	danger?: boolean
}

export interface ConfirmRequest extends ConfirmOptions {
	id: number
	resolve: (confirmed: boolean) => void
}

type Handler = (request: ConfirmRequest) => void

let handler: Handler | null = null
let counter = 0

export function registerConfirmHandler(next: Handler): () => void {
	handler = next
	return () => {
		if (handler === next) handler = null
	}
}

/** App-styled replacement for window.confirm. Resolves true when confirmed, false when cancelled or dismissed. */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
	return new Promise((resolve) => {
		if (!handler) return resolve(false)
		counter += 1
		handler({ ...options, id: counter, resolve })
	})
}
