import { api } from "@/core/http/client"
import type { Payment, PaymentPayload } from "@/core/types/payment-types"

function base(userId: number): string {
	return "/users/" + userId + "/payment"
}

export const paymentService = {
	async create(userId: number, invoiceId: number, payload: PaymentPayload): Promise<Payment> {
		const response = await api.postEvents("/users/" + userId + "/invoice/" + invoiceId + "/payment", payload)
		return response.data.data
	},
	async remove(userId: number, paymentId: number): Promise<void> {
		await api.deleteEvents(base(userId) + "/" + paymentId + "/delete")
	},
}
