export interface Vehicle {
	id: number
	customer_id: number
	vehicle_number: string
	vehicle_type: string
	model: string
	created_at: string
}

export interface VehiclePayload {
	vehicle_number: string
	vehicle_type: string
	model: string
}

export interface VehicleListParams {
	page?: number
	limit?: number
	search?: string
}
