export type ToastKind = "success" | "error"

export interface ToastMessage {
	id: number
	kind: ToastKind
	text: string
}

type Listener = (message: ToastMessage) => void

const listeners = new Set<Listener>()
let counter = 0

export function subscribeToast(listener: Listener): () => void {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}

export function showToast(text: string, kind: ToastKind = "success"): void {
	counter += 1
	listeners.forEach((listener) => listener({ id: counter, kind, text }))
}
