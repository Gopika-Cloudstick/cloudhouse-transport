import { api } from "@/core/http/client"
import type { Paginated } from "@/core/types/api-types"
import type { Vehicle, VehicleListParams, VehiclePayload } from "@/core/types/vehicle-types"
import { toQueryString } from "@/core/utils/query"
import type { VehicleConflict } from "@/core/utils/vehicle"

function base(userId: number, customerId: number): string {
	return "/users/" + userId + "/customer/" + customerId + "/vehicle"
}

export interface VehicleCheck {
	numbers: string[]
	/** The customer the numbers are being added to (0 or left out for a new customer). */
	customer_id?: number
	/** The vehicle being edited, so its own saved number is not reported as taken. */
	exclude_vehicle_id?: number
}

export const vehicleService = {
	/** Which of the numbers are already registered to a customer (vehicle numbers are unique across all customers). */
	async check(userId: number, payload: VehicleCheck): Promise<VehicleConflict[]> {
		const response = await api.postEvents("/users/" + userId + "/vehicle/check", payload)
		return response.data.data
	},
	async create(userId: number, customerId: number, vehicles: VehiclePayload[]): Promise<Vehicle[]> {
		const response = await api.postEvents(base(userId, customerId), { vehicles })
		return response.data.data
	},
	async list(userId: number, customerId: number, params: VehicleListParams): Promise<Paginated<Vehicle>> {
		const response = await api.getEvents(base(userId, customerId) + toQueryString(params))
		return response.data.message
	},
	async update(userId: number, customerId: number, vehicleId: number, payload: VehiclePayload): Promise<Vehicle> {
		const response = await api.patchEvent(base(userId, customerId) + "/" + vehicleId + "/update", payload)
		return response.data.data
	},
	async remove(userId: number, customerId: number, vehicleId: number): Promise<void> {
		await api.deleteEvents(base(userId, customerId) + "/" + vehicleId + "/delete")
	},
}
