import { api } from "@/core/http/client"
import type { Paginated } from "@/core/types/api-types"
import type { Invoice, InvoiceListParams, InvoicePayload } from "@/core/types/invoice-types"
import { toQueryString } from "@/core/utils/query"

function base(userId: number): string {
	return "/users/" + userId + "/invoice"
}

export const invoiceService = {
	async create(userId: number, payload: InvoicePayload): Promise<Invoice> {
		const response = await api.postEvents(base(userId), payload)
		return response.data.data
	},
	async list(userId: number, params: InvoiceListParams): Promise<Paginated<Invoice>> {
		const response = await api.getEvents(base(userId) + toQueryString(params))
		return response.data.message
	},
	async getById(userId: number, invoiceId: number): Promise<Invoice> {
		const response = await api.getEvents(base(userId) + "/" + invoiceId)
		return response.data.data
	},
	async update(userId: number, invoiceId: number, payload: InvoicePayload): Promise<Invoice> {
		const response = await api.patchEvent(base(userId) + "/" + invoiceId + "/update", payload)
		return response.data.data
	},
	async cancel(userId: number, invoiceId: number, reason: string): Promise<void> {
		await api.patchEvent(base(userId) + "/" + invoiceId + "/cancel", { reason })
	},
	async close(userId: number, invoiceId: number, note: string): Promise<void> {
		await api.patchEvent(base(userId) + "/" + invoiceId + "/close", { note })
	},
	async reopen(userId: number, invoiceId: number): Promise<void> {
		await api.patchEvent(base(userId) + "/" + invoiceId + "/reopen")
	},
	async remove(userId: number, invoiceId: number): Promise<void> {
		await api.deleteEvents(base(userId) + "/" + invoiceId + "/delete")
	},
}
