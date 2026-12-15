import { api } from "@/core/http/client"
import type { Bank } from "@/core/types/bank-types"

function base(userId: number): string {
	return "/users/" + userId + "/bank"
}

export const bankService = {
	async list(userId: number): Promise<Bank[]> {
		const response = await api.getEvents(base(userId))
		return response.data.data
	},
	async create(userId: number, name: string): Promise<Bank> {
		const response = await api.postEvents(base(userId), { name })
		return response.data.data
	},
	async remove(userId: number, bankId: number): Promise<void> {
		await api.deleteEvents(base(userId) + "/" + bankId + "/delete")
	},
}
