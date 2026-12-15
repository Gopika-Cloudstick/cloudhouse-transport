import axios from "axios"
import type { AxiosRequestConfig } from "axios"

import { API_URL } from "./config"
import { tokenHolder } from "./token"

export const client = axios.create({ baseURL: API_URL, timeout: 30000 })

client.interceptors.request.use((config) => {
	const token = tokenHolder.get()
	if (token) config.headers.set("Authorization", "Bearer " + token)
	// React Native adds the multipart boundary itself, so the type must not carry one of ours
	if (config.data instanceof FormData) config.headers.set("Content-Type", "multipart/form-data")
	else if (!config.headers.has("Content-Type")) config.headers.set("Content-Type", "application/json; charset=UTF-8")
	return config
})

client.interceptors.response.use(
	(response) => response,
	(error) => {
		const isLogin = String(error.config?.url ?? "").endsWith("/login")
		if (error.response?.status === 401 && !isLogin) {
			tokenHolder.reportUnauthorized(String(error.config?.headers?.get?.("Authorization") ?? "").replace(/^Bearer /, ""))
		}
		return Promise.reject(error)
	},
)

export const api = {
	getEvents: (url: string, config?: AxiosRequestConfig) => client.get(url, config),
	postEvents: (url: string, data?: object | FormData, config?: AxiosRequestConfig) => client.post(url, data, config),
	patchEvent: (url: string, data?: object | FormData, config?: AxiosRequestConfig) => client.patch(url, data, config),
	deleteEvents: (url: string, config?: AxiosRequestConfig) => client.delete(url, config),
}
