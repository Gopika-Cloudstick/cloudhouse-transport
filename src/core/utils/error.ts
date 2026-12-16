import axios from "axios"

export const NO_CONNECTION = "Cannot reach the server, please check your connection"

export function getErrorMessage(error: unknown): string {
	if (axios.isAxiosError(error)) {
		const message = error.response?.data?.error
		if (typeof message === "string" && message) return message
		if (!error.response) return NO_CONNECTION
		if (error.response.status >= 500) return "The server is not responding, please try again shortly"
	}
	return "Something went wrong, please try again"
}

/** The request went out but no answer came back, so a save may or may not have happened. */
export function isNoReply(error: unknown): boolean {
	return axios.isAxiosError(error) && !error.response
}

export function httpStatus(error: unknown): number | undefined {
	return axios.isAxiosError(error) ? error.response?.status : undefined
}
