import { router } from "expo-router"

import { PERMISSIONS } from "@/core/permissions"
import { customerService } from "@/core/services/customerService"
import type { Customer, CustomerPayload } from "@/core/types/customer-types"
import { confirmAction } from "@/core/utils/confirm"
import { getErrorMessage } from "@/core/utils/error"
import { customerLabel } from "@/core/utils/format"
import { showToast } from "@/core/utils/toast"
import { refreshAfter } from "@/hooks/query-client"
import { usePermission, useUserId } from "@/hooks/use-session"
import type { Action } from "@/ui/sheet"

/** The saved fields as the server expects them back. */
export function toPayload(customer: Customer): CustomerPayload {
	const { id: _id, created_at: _createdAt, outstanding: _outstanding, ...payload } = customer
	return payload
}

/** What this user may do with a customer, as entries for an action sheet. */
export function useCustomerActions(onDeleted?: () => void) {
	const userId = useUserId()
	const canEdit = usePermission(PERMISSIONS.customerEdit)
	const canDelete = usePermission(PERMISSIONS.customerDelete)

	const toggleActive = async (customer: Customer) => {
		try {
			await customerService.update(userId, customer.id, { ...toPayload(customer), is_active: !customer.is_active })
			showToast(`Customer ${customerLabel(customer)} marked ${customer.is_active ? "inactive" : "active"}`)
		} catch (error) {
			showToast(getErrorMessage(error), "error")
		}
		void refreshAfter("customers")
	}

	const remove = async (customer: Customer) => {
		if (!(await confirmAction({ title: "Delete customer", message: `Delete ${customerLabel(customer)}? This cannot be undone.`, confirmLabel: "Delete", danger: true }))) return
		try {
			await customerService.remove(userId, customer.id)
			showToast(`Customer ${customerLabel(customer)} deleted`)
			onDeleted?.()
		} catch (error) {
			showToast(getErrorMessage(error), "error")
		}
		void refreshAfter("customers")
	}

	return (customer: Customer): Action[] => [
		...(canEdit
			? [
					{ label: "Edit", icon: "edit" as const, onPress: () => router.push(`/customers/${customer.id}/edit`) },
					{ label: customer.is_active ? "Mark inactive" : "Mark active", icon: customer.is_active ? ("ban" as const) : ("check" as const), onPress: () => void toggleActive(customer) },
				]
			: []),
		...(canDelete ? [{ label: "Delete", icon: "trash" as const, danger: true, onPress: () => void remove(customer) }] : []),
	]
}
