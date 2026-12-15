import { api } from "@/core/http/client"
import type { Currency } from "@/core/types/api-types"
import type { Dashboard, DashboardPeriod } from "@/core/types/dashboard-types"
import { toQueryString } from "@/core/utils/query"

export const dashboardService = {
	/** The period only affects the financial overview (expenses, net balance); the other figures are all-time. */
	async get(userId: number, currency: Currency, period: DashboardPeriod = {}): Promise<Dashboard> {
		const response = await api.getEvents("/users/" + userId + "/dashboard" + toQueryString({ currency, ...period }))
		return response.data.data
	},
}
