import { api } from "@/core/http/client"
import type { Paginated } from "@/core/types/api-types"
import { toQueryString } from "@/core/utils/query"
import type { Customer, CustomerListParams, CustomerPayload } from "@/core/types/customer-types"

function base(userId: number): string {
	return "/users/" + userId + "/customer"
}

export const customerService = {
	async create(userId: number, payload: CustomerPayload): Promise<Customer> {
		const response = await api.postEvents(base(userId), payload)
		return response.data.data
	},
	async list(userId: number, params: CustomerListParams): Promise<Paginated<Customer>> {
		const response = await api.getEvents(base(userId) + toQueryString(params))
		return response.data.message
	},
	async getById(userId: number, customerId: number): Promise<Customer> {
		const response = await api.getEvents(base(userId) + "/" + customerId)
		return response.data.data
	},
	async update(userId: number, customerId: number, payload: CustomerPayload): Promise<Customer> {
		const response = await api.patchEvent(base(userId) + "/" + customerId + "/update", payload)
		return response.data.data
	},
	async remove(userId: number, customerId: number): Promise<void> {
		await api.deleteEvents(base(userId) + "/" + customerId + "/delete")
	},
}
