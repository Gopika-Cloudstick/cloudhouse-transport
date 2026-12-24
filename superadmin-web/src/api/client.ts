import axios, { AxiosError } from "axios"
import { clearSession, readSession } from "../auth/storage"

export const API_URL = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "")

export const http = axios.create({ baseURL: `${API_URL}/api/v1/platform`, timeout: 30000 })

let onSignedOut: () => void = () => {}

/** Called when the server ends the session (401), so the app can go back to the sign-in page. */
export function setSignedOutHandler(handler: () => void) {
	onSignedOut = handler
}

// The optional reason of a save that makes several changes (the business wizard's "Reason (optional)"): sent with each
// change of that save, and recorded by the server on every audit row (backend AuditReasonHeader).
let auditReason = ""

/** Runs `save` with `reason` recorded in the audit log for each change it makes; an empty reason records none. */
export async function withAuditReason<T>(reason: string, save: () => Promise<T>): Promise<T> {
	auditReason = reason.trim().replace(/\s+/g, " ").slice(0, 500)
	try {
		return await save()
	} finally {
		auditReason = ""
	}
}

http.interceptors.request.use((config) => {
	const session = readSession()
	if (session) config.headers.set("Authorization", `Bearer ${session.token}`)
	// only on changes: a read made meanwhile (a list refreshing) is not part of the save
	if (auditReason && config.method && config.method.toLowerCase() !== "get") config.headers.set("X-Audit-Reason", encodeURIComponent(auditReason))
	return config
})

http.interceptors.response.use(
	(response) => response,
	(error: AxiosError) => {
		const signingIn = error.config?.url === "/login"
		if (error.response?.status === 401 && !signingIn) {
			clearSession()
			onSignedOut()
		}
		return Promise.reject(error)
	},
)

/** The message to show for a failed request: the server's own message when it sent one. */
export function errorMessage(error: unknown, fallback = "Something went wrong, please try again"): string {
	if (axios.isAxiosError(error)) {
		const body = error.response?.data as { error?: unknown } | undefined
		if (typeof body?.error === "string" && body.error !== "") return body.error
		if (!error.response) return "Can't reach the server. Check the connection and try again"
		if (error.response.status === 429) return "Too many attempts, please wait a minute and try again"
	}
	return fallback
}
