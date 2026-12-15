import { useCallback } from "react"

import { filterSet } from "@/store/filters-slice"
import { useAppDispatch, useAppSelector } from "@/store/store"

/** Like useState for a text value, but remembered until sign-out, so a list looks the same when the user comes back. */
export function useRemembered<T extends string = string>(key: string, initial: NoInfer<T>): [T, (value: T) => void] {
	const dispatch = useAppDispatch()
	const value = useAppSelector((state) => (state.filters[key] as T | undefined) ?? initial)
	const set = useCallback((next: T) => dispatch(filterSet({ key, value: next })), [dispatch, key])
	return [value, set]
}
