import type { AxiosRequestConfig } from "axios"

import { api } from "@/core/http/client"
import type { Paginated } from "@/core/types/api-types"
import type { Expense, ExpenseFilters, ExpenseListParams, ExpensePayload, ExpenseSummaryResult } from "@/core/types/expense-types"
import type { LocalFile } from "@/core/utils/attachments"
import { toQueryString } from "@/core/utils/query"

function base(userId: number): string {
	return "/users/" + userId + "/expense"
}

/** Up to 5 files of 5 MB each can take a while on a slow connection. */
const UPLOAD_TIMEOUT = 5 * 60 * 1000

/** With files, the expense goes as a multipart form: its JSON in "payload" and each file in "files". */
function expenseBody(payload: ExpensePayload, files: LocalFile[]): object | FormData {
	if (files.length === 0) return payload
	const form = new FormData()
	form.append("payload", JSON.stringify(payload))
	files.forEach((file) => form.append("files", { uri: file.uri, name: file.name, type: file.type } as unknown as Blob))
	return form
}

function uploadConfig(files: LocalFile[], onProgress?: (percent: number) => void): AxiosRequestConfig | undefined {
	if (files.length === 0) return undefined
	return {
		timeout: UPLOAD_TIMEOUT,
		onUploadProgress: (event) => {
			if (onProgress && event.total) onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)))
		},
	}
}

export const expenseService = {
	async list(userId: number, params: ExpenseListParams): Promise<Paginated<Expense>> {
		const response = await api.getEvents(base(userId) + toQueryString(params))
		return response.data.message
	},
	async getById(userId: number, expenseId: number): Promise<Expense> {
		const response = await api.getEvents(base(userId) + "/" + expenseId)
		return response.data.data
	},
	async summary(userId: number, filters: ExpenseFilters & { group?: "day" | "week" | "month" }): Promise<ExpenseSummaryResult> {
		const response = await api.getEvents(base(userId) + "/summary" + toQueryString(filters))
		return response.data.data
	},
	async create(userId: number, payload: ExpensePayload, files: LocalFile[] = [], onProgress?: (percent: number) => void): Promise<Expense> {
		const response = await api.postEvents(base(userId), expenseBody(payload, files), uploadConfig(files, onProgress))
		return response.data.data
	},
	async update(userId: number, expenseId: number, payload: ExpensePayload, files: LocalFile[] = [], onProgress?: (percent: number) => void): Promise<Expense> {
		const response = await api.patchEvent(base(userId) + "/" + expenseId + "/update", expenseBody(payload, files), uploadConfig(files, onProgress))
		return response.data.data
	},
	/** Address of one attachment. The request needs the sign-in token, so it cannot be opened as a plain link. */
	attachmentPath(userId: number, expenseId: number, attachmentId: number): string {
		return base(userId) + "/" + expenseId + "/attachment/" + attachmentId
	},
	async remove(userId: number, expenseId: number): Promise<void> {
		await api.deleteEvents(base(userId) + "/" + expenseId + "/delete")
	},
}
