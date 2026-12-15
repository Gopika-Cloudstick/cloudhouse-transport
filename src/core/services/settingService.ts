import { api } from "@/core/http/client"
import type { Setting, SettingPayload } from "@/core/types/setting-types"

function base(userId: number): string {
	return "/users/" + userId + "/setting"
}

export const settingService = {
	async get(userId: number): Promise<Setting> {
		const response = await api.getEvents(base(userId))
		return response.data.data
	},
	async update(userId: number, payload: SettingPayload): Promise<Setting> {
		const response = await api.patchEvent(base(userId) + "/update", payload)
		return response.data.data
	},
}
