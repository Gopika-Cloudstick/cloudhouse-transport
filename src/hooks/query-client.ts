import { QueryClient } from "@tanstack/react-query"

import { isNoReply } from "@/core/utils/error"

export const CACHE_LIFETIME = 12 * 60 * 60 * 1000

export const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			// always try: "offline" phones can still reach a server on the same network, and a failed try keeps the saved data
			networkMode: "offlineFirst",
			gcTime: CACHE_LIFETIME,
			staleTime: 5000,
			// the server's own refusals (400, 403, 404 ...) will not change by asking again
			retry: (count, error) => isNoReply(error) && count < 1,
			retryDelay: 1000,
		},
		// a save is never repeated automatically: it could record a payment twice
		mutations: { networkMode: "always", retry: false, gcTime: 0 },
	},
})

type Area = "invoices" | "customers" | "expenses" | "categories" | "banks" | "settings" | "staff"

// what a change also affects: section 8 of MOBILE_IMPLEMENTATION_PLAN.md
const AFFECTED: Record<Area, string[]> = {
	invoices: ["invoices", "invoice", "customers", "customer", "dashboard", "setting"],
	customers: ["customers", "customer", "vehicles", "invoices", "invoice", "dashboard"],
	expenses: ["expenses", "expense", "expense-summary", "categories", "dashboard"],
	categories: ["categories", "expenses", "expense", "expense-summary", "dashboard"],
	banks: ["banks"],
	settings: ["setting"],
	staff: ["staff"],
}

/** Reloads everything a change touches. Server replies to changes can be incomplete, so they are never put in the cache. */
export function refreshAfter(area: Area): Promise<void> {
	const keys = AFFECTED[area]
	return queryClient.invalidateQueries({ predicate: (query) => keys.includes(String(query.queryKey[0])) })
}
