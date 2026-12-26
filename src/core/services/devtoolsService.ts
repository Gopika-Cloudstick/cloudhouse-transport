import { api } from "@/core/http/client"

/** The DevTools PIN set in the CloudHouse console. The server only answers whether the PIN is right. */
export const devtoolsService = {
	async verifyPin(pin: string): Promise<boolean> {
		const response = await api.postEvents("/devtools/verify-pin", { pin })
		return response.data?.data?.valid === true
	},
}
