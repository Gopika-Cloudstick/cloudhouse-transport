import { useEffect, useState } from "react"

// The outcome of a console action as a toast, the way the POS console shows it (sonner: top centre, coloured success
// and error, at most three at once), without the library: a tiny store and one host mounted at the root.

type Kind = "success" | "error"
export interface ToastItem {
	id: number
	kind: Kind
	message: string
}

const VISIBLE = 3
const DURATION = 4000
let items: ToastItem[] = []
let nextId = 1
const listeners = new Set<(list: ToastItem[]) => void>()

function publish() {
	listeners.forEach((listener) => listener(items))
}

function push(kind: Kind, message: string) {
	const item = { id: nextId++, kind, message }
	items = [...items, item].slice(-VISIBLE)
	publish()
	window.setTimeout(() => dismissToast(item.id), DURATION)
}

export function dismissToast(id: number) {
	items = items.filter((item) => item.id !== id)
	publish()
}

/** Clears every toast (tests). */
export function resetToasts() {
	items = []
	publish()
}

export const toast = {
	success: (message: string) => push("success", message),
	error: (message: string) => push("error", message),
}

/** Where the toasts appear; mounted once at the root of the console. */
export function Toaster() {
	const [list, setList] = useState(items)
	useEffect(() => {
		listeners.add(setList)
		return () => {
			listeners.delete(setList)
		}
	}, [])
	if (list.length === 0) return null
	return (
		<section className="sa-toaster" aria-label="Notifications">
			{list.map((item) => (
				<div key={item.id} className={`sa-toast ${item.kind}`} role={item.kind === "error" ? "alert" : "status"}>
					<span className="sa-toast-icon" aria-hidden="true">
						{item.kind === "success" ? "✓" : "!"}
					</span>
					<span className="sa-toast-text">{item.message}</span>
					<button type="button" className="sa-toast-close" aria-label="Close" onClick={() => dismissToast(item.id)}>
						×
					</button>
				</div>
			))}
		</section>
	)
}
