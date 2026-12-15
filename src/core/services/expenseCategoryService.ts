import { api } from "@/core/http/client"
import type { ExpenseCategory } from "@/core/types/expense-types"

function base(userId: number): string {
	return "/users/" + userId + "/expense-category"
}

export const expenseCategoryService = {
	async list(userId: number, activeOnly = false): Promise<ExpenseCategory[]> {
		const response = await api.getEvents(base(userId) + (activeOnly ? "?active=true" : ""))
		return response.data.data
	},
	async create(userId: number, name: string): Promise<ExpenseCategory> {
		const response = await api.postEvents(base(userId), { name })
		return response.data.data
	},
	async update(userId: number, categoryId: number, changes: { name?: string; is_active?: boolean }): Promise<ExpenseCategory> {
		const response = await api.patchEvent(base(userId) + "/" + categoryId + "/update", changes)
		return response.data.data
	},
	async remove(userId: number, categoryId: number): Promise<void> {
		await api.deleteEvents(base(userId) + "/" + categoryId + "/delete")
	},
}
