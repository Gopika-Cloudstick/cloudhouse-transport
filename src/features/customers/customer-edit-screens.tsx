import { router, useLocalSearchParams } from "expo-router"
import { useState } from "react"

import { PERMISSIONS } from "@/core/permissions"
import { useCustomer } from "@/hooks/queries"
import { usePermission } from "@/hooks/use-session"
import { BackHeader, Loading, QueryGate, Screen, StateMessage } from "@/ui/layout"
import { CustomerForm } from "./customer-form"

const NOT_ALLOWED = "You do not have permission to do this"

export function CustomerNewScreen() {
	const { then } = useLocalSearchParams<{ then?: string }>()
	const allowed = usePermission(PERMISSIONS.customerCreate)
	if (!allowed) {
		return (
			<Screen header={<BackHeader title="Add customer" icon="close" />}>
				<StateMessage icon="lock" text={NOT_ALLOWED} />
			</Screen>
		)
	}
	// coming from a new invoice, the customer's page is next: an invoice also needs a vehicle
	return <CustomerForm onAdded={then === "invoice" ? (customer) => router.replace(`/customers/${customer.id}`) : undefined} />
}

export function CustomerEditScreen() {
	const customerId = Number(useLocalSearchParams<{ customerId: string }>().customerId)
	const allowed = usePermission(PERMISSIONS.customerEdit)
	const query = useCustomer(customerId)
	// wait for the latest saved details once; later reloads must not disturb the open form
	const [ready, setReady] = useState(false)
	if (!ready && query.data && !query.isFetching) setReady(true)

	if (allowed && ready && query.data) return <CustomerForm customer={query.data} />
	return (
		<Screen header={<BackHeader title="Edit customer" icon="close" />}>
			{allowed ? (
				<QueryGate query={query} notFound="This customer no longer exists">
					{() => <Loading />}
				</QueryGate>
			) : (
				<StateMessage icon="lock" text={NOT_ALLOWED} />
			)}
		</Screen>
	)
}
