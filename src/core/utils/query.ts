/** Same output as the web version, written without URLSearchParams because React Native's copy of it is incomplete. */
export function toQueryString(params: object): string {
	const parts = Object.entries(params)
		.filter(([, value]) => value !== undefined && value !== null && value !== "")
		.map(([key, value]) => encodeURIComponent(key) + "=" + encodeURIComponent(String(value)))
	return parts.length > 0 ? "?" + parts.join("&") : ""
}
