import { useState } from "react"

/**
 * True once the data a form starts from is up to date: a form keeps its first values, so it must not open on an older
 * saved copy while a reload is still running. Stays true afterwards, so a later reload never closes the form.
 */
export function useFresh(query: { data: unknown; isFetching: boolean }): boolean {
	const settled = query.data !== undefined && !query.isFetching
	const [ready, setReady] = useState(settled)
	if (settled && !ready) setReady(true)
	return ready || settled
}
