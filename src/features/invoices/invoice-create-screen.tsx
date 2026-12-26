import { router, useLocalSearchParams } from "expo-router"
import { useRef, useState } from "react"

import { PERMISSIONS } from "@/core/permissions"
import { invoiceService } from "@/core/services/invoiceService"
import type { InvoicePayload } from "@/core/types/invoice-types"
import { confirmAction } from "@/core/utils/confirm"
import { getErrorMessage } from "@/core/utils/error"
import { customerLabel, formatMoney, toDateInput } from "@/core/utils/format"
import { showToast } from "@/core/utils/toast"
import { sessionTimeLeft } from "@/features/auth/session"
import { useCustomerOptions, useRefreshOnFocus } from "@/hooks/queries"
import { refreshAfter } from "@/hooks/query-client"
import { useLeaveGuard, useSave } from "@/hooks/use-form-save"
import { usePermission, useUserId } from "@/hooks/use-session"
import { BackHeader, QueryGate, Screen, StateMessage } from "@/ui/layout"
import { InvoiceForm } from "./invoice-form"
import { InvoiceStart } from "./invoice-start"
import type { InvoiceStartChoice } from "./invoice-start"

const WARN_BEFORE = 20 * 60 * 1000

export function InvoiceCreateScreen() {
	const userId = useUserId()
	const { customer_id: customerParam } = useLocalSearchParams<{ customer_id?: string }>()
	const mayCreate = usePermission(PERMISSIONS.invoiceCreate)
	const mayAddCustomer = usePermission(PERMISSIONS.customerCreate)
	const customers = useCustomerOptions()
	useRefreshOnFocus(customers)
	const [choice, setChoice] = useState<InvoiceStartChoice | null>(null)
	// coming back to "Change customer or vehicle" keeps the form underneath, with everything typed in it
	const [choosing, setChoosing] = useState(true)
	const [dirty, setDirty] = useState(false)
	const { saving, error, unconfirmed, save, reset, setError } = useSave()
	const { finish, leave } = useLeaveGuard({ dirty, saving })
	const sent = useRef<{ payload: InvoicePayload; total: number } | null>(null)

	const start = (next: InvoiceStartChoice) => {
		setChoice(next)
		setChoosing(false)
		const left = sessionTimeLeft()
		if (left > 0 && left < WARN_BEFORE) showToast(`You will be asked to sign in again in about ${Math.max(1, Math.round(left / 60000))} minutes. What you type here will be kept`)
	}

	const open = (invoiceId: number) => finish(() => router.replace(`/invoices/${invoiceId}`))

	const submit = async (payload: InvoicePayload, total: number) => {
		sent.current = { payload, total }
		let createdId = 0
		const done = await save(async () => {
			const created = await invoiceService.create(userId, payload)
			createdId = created.id
			showToast(`Invoice ${created.invoice_number} created for ${customerLabel(choice?.customer ?? created.customer)}`)
		}, true)
		void refreshAfter("invoices")
		if (done) open(createdId)
	}

	/** The save got no answer. Looks for an invoice that matches what was sent and lets the user decide. */
	const check = async () => {
		const last = sent.current
		if (!last) return
		try {
			const { payload, total } = last
			const recent = (await invoiceService.list(userId, { page: 1, limit: 10, customer_id: payload.customer_id })).data ?? []
			const match = recent.find((invoice) => invoice.vehicle_id === payload.vehicle_id && Math.abs(invoice.total - total) < 0.005 && toDateInput(invoice.issue_date) === payload.issue_date && toDateInput(invoice.due_date ?? "") === payload.due_date)
			if (!match) {
				reset()
				showToast("The invoice was not created. You can save it now", "error")
				return
			}
			const same = await confirmAction({ title: "This invoice may already exist", message: `Invoice ${match.invoice_number} has the same customer, vehicle, dates and total (${formatMoney(match.total)}). Open it instead of creating another one?`, confirmLabel: "Open it", cancelLabel: "It is different" })
			if (same) open(match.id)
			else reset()
		} catch (problem) {
			setError(getErrorMessage(problem))
		}
	}

	if (!mayCreate) {
		return (
			<Screen header={<BackHeader title="New invoice" icon="close" />}>
				<StateMessage icon="lock" text="You do not have permission to create invoices." />
			</Screen>
		)
	}
	if (!customers.data || customers.data.length === 0) {
		return (
			<Screen header={<BackHeader title="New invoice" icon="close" />}>
				<QueryGate query={customers}>
					{() => <StateMessage icon="customers" text="Add an active customer first, then create an invoice." action={mayAddCustomer ? "Add customer" : undefined} onAction={() => router.push("/customers/new?then=invoice")} />}
				</QueryGate>
			</Screen>
		)
	}
	if (choosing || !choice) {
		return (
			<InvoiceStart
				customers={customers.data}
				initial={choice ? { customerId: choice.customer.id, vehicleId: choice.vehicle.id, vatIncluded: choice.vatIncluded } : { customerId: Number(customerParam) || undefined }}
				onStart={start}
				onBack={() => (choice && dirty ? setChoosing(false) : leave())}
			/>
		)
	}
	return (
		<InvoiceForm
			// another VAT choice starts the items again with the matching rate; otherwise the form is kept
			key={String(choice.vatIncluded)}
			customer={choice.customer}
			vehicle={choice.vehicle}
			initialVatIncluded={choice.vatIncluded}
			saving={saving}
			unconfirmed={unconfirmed}
			error={error}
			onDirty={setDirty}
			onSubmit={(payload, total) => void submit(payload, total)}
			onCheck={() => void check()}
			onBack={leave}
		/>
	)
}
