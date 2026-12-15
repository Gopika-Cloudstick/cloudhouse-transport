import { api } from "@/core/http/client"
import type { Staff, StaffCreateResult, StaffPayload } from "@/core/types/staff-types"

function base(userId: number): string {
	return "/users/" + userId + "/staff"
}

export const staffService = {
	async list(userId: number): Promise<Staff[]> {
		const response = await api.getEvents(base(userId))
		return response.data.data
	},
	/** Creates the account with a generated password, returned once so it can be handed over. */
	async create(userId: number, payload: StaffPayload): Promise<StaffCreateResult> {
		const response = await api.postEvents(base(userId), payload)
		return { ...response.data.data, message: response.data.message }
	},
	async update(userId: number, staffId: number, payload: StaffPayload): Promise<{ staff: Staff; message: string }> {
		const response = await api.patchEvent(base(userId) + "/" + staffId + "/update", payload)
		return { staff: response.data.data, message: response.data.message }
	},
	/** Sets the typed password and signs the staff member out everywhere. */
	async resetPassword(userId: number, staffId: number, password: string): Promise<void> {
		await api.patchEvent(base(userId) + "/" + staffId + "/reset-password", { password })
	},
	async remove(userId: number, staffId: number): Promise<void> {
		await api.deleteEvents(base(userId) + "/" + staffId + "/delete")
	},
}
