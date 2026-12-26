import { useEffect, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { platformApi } from "../api/platform"

/** A business's logo as an image URL, or null when it has none. The logo is fetched with the console's sign-in (it is
 * not public), once per logo version, and shared with the Logo dialog's preview through the same query. */
export function useLogoUrl(businessId: number, logoUpdatedAt: string | null | undefined): string | null {
	const logo = useQuery({
		queryKey: ["logo", businessId, logoUpdatedAt],
		queryFn: () => platformApi.logoBlob(businessId),
		enabled: !!logoUpdatedAt,
		staleTime: Infinity,
	})
	const [url, setUrl] = useState<string | null>(null)
	useEffect(() => {
		if (!logo.data || typeof URL.createObjectURL !== "function") {
			setUrl(null)
			return
		}
		const next = URL.createObjectURL(logo.data)
		setUrl(next)
		return () => URL.revokeObjectURL(next)
	}, [logo.data])
	return url
}
