import { api } from "@/core/http/client"
import type { AuthUser, LoginPayload, LoginResult, PasswordPayload } from "@/core/types/auth-types"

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
	/** Returns a fresh session token: other devices are signed out, this one stays signed in. */
	async changePassword(userId: number, payload: PasswordPayload): Promise<string | undefined> {
		const response = await api.patchEvent(base(userId) + "/password", payload)
		return response.data.data?.token
	},
}
