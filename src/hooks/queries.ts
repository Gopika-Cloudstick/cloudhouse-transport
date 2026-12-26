import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { useFocusEffect } from "expo-router"
import { useCallback, useEffect, useRef } from "react"

import { locale } from "@/core/locale"
import { authService } from "@/core/services/authService"
import { bankService } from "@/core/services/bankService"
import { customerService } from "@/core/services/customerService"
import { dashboardService } from "@/core/services/dashboardService"
import { expenseCategoryService } from "@/core/services/expenseCategoryService"
import { expenseService } from "@/core/services/expenseService"
import { invoiceService } from "@/core/services/invoiceService"
import { settingService } from "@/core/services/settingService"
import { staffService } from "@/core/services/staffService"
import { vehicleService } from "@/core/services/vehicleService"
import type { Paginated } from "@/core/types/api-types"
import type { ExpenseFilters } from "@/core/types/expense-types"
import type { PeriodRange } from "@/core/utils/period"
import { useAppSelector } from "@/store/store"
import { useUserId } from "./use-session"

const PAGE_SIZE = 20

/** A list that loads more rows while scrolling. Rows moved to another page by a change elsewhere are shown once. */
function usePagedList<T extends { id: number }>(key: string, filters: object, load: (userId: number, page: { page: number; limit: number }) => Promise<Paginated<T>>) {
	const userId = useUserId()
	const query = useInfiniteQuery({
		queryKey: [key, userId, filters],
		queryFn: ({ pageParam }) => load(userId, { page: pageParam, limit: PAGE_SIZE }),
		initialPageParam: 1,
		getNextPageParam: (last) => (last.page < last.total_pages ? last.page + 1 : undefined),
		placeholderData: keepPreviousData,
		enabled: userId > 0,
	})
	const seen = new Set<number>()
	const rows = (query.data?.pages ?? []).flatMap((page) => page.data ?? []).filter((row) => !seen.has(row.id) && seen.add(row.id))
	return { query, rows, total: query.data?.pages[0]?.total ?? 0 }
}

export function useCustomers(filters: { search: string; is_active: string }) {
	return usePagedList("customers", filters, (userId, page) => customerService.list(userId, { ...page, ...filters }))
}

export function useInvoices(filters: { search: string; status: string; customer_id?: number }) {
	return usePagedList("invoices", filters, (userId, page) => invoiceService.list(userId, { ...page, ...filters }))
}

export function useExpenses(filters: ExpenseFilters) {
	return usePagedList("expenses", filters, (userId, page) => expenseService.list(userId, { ...page, ...filters }))
}

export function useExpenseSummary(filters: ExpenseFilters, enabled: boolean) {
	const userId = useUserId()
	return useQuery({ queryKey: ["expense-summary", userId, filters], queryFn: async () => (await expenseService.summary(userId, filters)).summary, placeholderData: keepPreviousData, enabled: enabled && userId > 0 })
}

/** Every active customer, for choosing one when an invoice is created. Page and limit 0 return all of them. */
export function useCustomerOptions() {
	const userId = useUserId()
	return useQuery({ queryKey: ["customers", userId, "options"], queryFn: async () => (await customerService.list(userId, { page: 0, limit: 0, is_active: "true" })).data ?? [] })
}

export function useCustomer(customerId: number) {
	const userId = useUserId()
	return useQuery({ queryKey: ["customer", userId, customerId], queryFn: () => customerService.getById(userId, customerId), enabled: customerId > 0 })
}

/** All invoices of one customer: without a page number the server returns every row. */
export function useCustomerInvoices(customerId: number) {
	const userId = useUserId()
	return useQuery({ queryKey: ["invoices", userId, "customer", customerId], queryFn: async () => (await invoiceService.list(userId, { customer_id: customerId, limit: 100 })).data ?? [], enabled: customerId > 0 })
}

export function useVehicles(customerId: number) {
	const userId = useUserId()
	return useQuery({ queryKey: ["vehicles", userId, customerId], queryFn: async () => (await vehicleService.list(userId, customerId, { page: 0, limit: 0 })).data ?? [], enabled: customerId > 0 })
}

export function useInvoice(invoiceId: number) {
	const userId = useUserId()
	return useQuery({ queryKey: ["invoice", userId, invoiceId], queryFn: () => invoiceService.getById(userId, invoiceId), enabled: invoiceId > 0 })
}

/** The logo printed on invoices, kept until the console changes it (the session carries the date it changed). */
export function useBusinessLogo() {
	const userId = useUserId()
	const changed = useAppSelector((state) => state.auth.user?.business?.logo_updated_at ?? null)
	return useQuery({
		queryKey: ["business-logo", userId, changed],
		queryFn: () => authService.businessLogo(userId),
		enabled: userId > 0 && changed !== null,
		staleTime: Infinity,
		retry: 1,
	})
}

export function useSetting() {
	const userId = useUserId()
	return useQuery({ queryKey: ["setting", userId], queryFn: () => settingService.get(userId) })
}

export function useDashboard(period: PeriodRange) {
	const userId = useUserId()
	const currency = locale().currency
	return useQuery({ queryKey: ["dashboard", userId, currency, period], queryFn: () => dashboardService.get(userId, currency, period), placeholderData: keepPreviousData })
}

export function useExpense(expenseId: number) {
	const userId = useUserId()
	return useQuery({ queryKey: ["expense", userId, expenseId], queryFn: () => expenseService.getById(userId, expenseId), enabled: expenseId > 0 })
}

export function useCategories() {
	const userId = useUserId()
	return useQuery({ queryKey: ["categories", userId], queryFn: async () => (await expenseCategoryService.list(userId)) ?? [] })
}

export function useBanks() {
	const userId = useUserId()
	return useQuery({ queryKey: ["banks", userId], queryFn: async () => (await bankService.list(userId)) ?? [] })
}

export function useStaff() {
	const userId = useUserId()
	return useQuery({ queryKey: ["staff", userId], queryFn: async () => (await staffService.list(userId)) ?? [] })
}

interface Refreshable {
	refetch: () => unknown
	isStale: boolean
}

/** Reloads when the user comes back to a screen that stayed open behind another one. */
export function useRefreshOnFocus(...queries: Refreshable[]): void {
	const latest = useRef(queries)
	useEffect(() => {
		latest.current = queries
	})
	const first = useRef(true)
	useFocusEffect(
		useCallback(() => {
			if (first.current) {
				first.current = false
				return
			}
			latest.current.forEach((query) => query.isStale && void query.refetch())
		}, []),
	)
}
