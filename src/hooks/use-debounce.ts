import { useEffect, useState } from "react"

export function useDebounce(value: string, delay = 400): string {
	const [debounced, setDebounced] = useState(value)
	useEffect(() => {
		const timer = setTimeout(() => setDebounced(value), delay)
		return () => clearTimeout(timer)
	}, [value, delay])
	// an emptied search applies straight away instead of waiting out the delay
	return value === "" ? "" : debounced
}
