import { api } from "@/core/http/client"
import type { Paginated } from "@/core/types/api-types"
import type { AuthUser, LoginPayload, LoginResult, PasswordPayload, SupportSessionRecord } from "@/core/types/auth-types"
import { bytesToBase64 } from "@/core/utils/base64"

const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"]

const LOGIN_PATH = "/login"

function base(userId: number): string {
	return "/users/" + userId
}

export const authService = {
	async login(payload: LoginPayload): Promise<LoginResult> {
		const response = await api.postEvents(LOGIN_PATH, payload)
		return response.data.data
	},
	/** The signed-in user with their current permissions. */
	async session(userId: number): Promise<AuthUser> {
		const response = await api.getEvents(base(userId) + "/session")
		return response.data.data
	},
	/** Exchanges a one-time code from the CloudHouse console for a support session. */
	async supportLogin(code: string): Promise<LoginResult> {
		const response = await api.postEvents(LOGIN_PATH + "/support", { code })
		return response.data.data
	},
	/** Ends the support session of the current token. */
	async endSupportSession(userId: number): Promise<void> {
		await api.postEvents(base(userId) + "/support-session/end")
	},
	/** Support sessions in the business (staff with access to Settings). */
	async supportSessions(userId: number): Promise<Paginated<SupportSessionRecord>> {
		const response = await api.getEvents(base(userId) + "/support-sessions", { params: { page: 1, limit: 50 } })
		return response.data.message
	},
	/** The business's logo as a data: URI for the printed invoice; "" when there is none. */
	async businessLogo(userId: number): Promise<string> {
		const response = await api.getEvents(base(userId) + "/business/logo", { responseType: "arraybuffer", validateStatus: (status) => status === 200 || status === 404 })
		const type = String(response.headers["content-type"] ?? "").split(";")[0].trim()
		if (response.status !== 200 || !LOGO_TYPES.includes(type)) return ""
		return `data:${type};base64,${bytesToBase64(new Uint8Array(response.data as ArrayBuffer))}`
	},
	/** Returns a fresh session token: other devices are signed out, this one stays signed in. */
	async changePassword(userId: number, payload: PasswordPayload): Promise<string | undefined> {
		const response = await api.patchEvent(base(userId) + "/password", payload)
		return response.data.data?.token
	},
}
