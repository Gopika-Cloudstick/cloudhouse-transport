import { useState } from "react"

import { PERMISSIONS } from "@/core/permissions"
import { invoiceService } from "@/core/services/invoiceService"
import type { Invoice, InvoicePayload } from "@/core/types/invoice-types"
import { customerLabel } from "@/core/utils/format"
import { invoiceHasVat } from "@/core/utils/invoice-vat"
import { showToast } from "@/core/utils/toast"
import { useInvoice } from "@/hooks/queries"
import { refreshAfter } from "@/hooks/query-client"
import { useLeaveGuard, useSave } from "@/hooks/use-form-save"
import { usePermission, useUserId } from "@/hooks/use-session"
import { BackHeader, QueryGate, Screen, StateMessage } from "@/ui/layout"
import { InvoiceForm } from "./invoice-form"

export function InvoiceEditScreen({ invoiceId }: { invoiceId: number }) {
	const query = useInvoice(invoiceId)
	const mayEdit = usePermission(PERMISSIONS.invoiceEdit)
	const mayManage = usePermission(PERMISSIONS.invoiceManage)
	// the form keeps the invoice it started with; a reload behind it must not replace what is being typed
	const [started, setStarted] = useState<Invoice | null>(null)
	if (!started && query.data?.items && !query.isFetching && query.data.status === "unpaid" && mayEdit) setStarted(query.data)
	if (started) return <EditForm invoice={started} />
	const ready = query.data && !query.isFetching
	return (
		<Screen header={<BackHeader title={query.data ? `Edit ${query.data.invoice_number}` : "Edit invoice"} icon="close" />}>
			{ready ? (
				<StateMessage
					icon="lock"
					text={!mayEdit ? "You do not have permission to edit invoices." : mayManage ? "Only an unpaid invoice can be edited. A paid or partially paid invoice can be cancelled or deleted instead." : "Only an unpaid invoice can be edited. It cannot be changed."}
				/>
			) : (
				<QueryGate query={query.isError ? query : { ...query, data: undefined }} notFound="This invoice no longer exists.">
					{() => null}
				</QueryGate>
			)}
		</Screen>
	)
}

function EditForm({ invoice }: { invoice: Invoice }) {
	const userId = useUserId()
	const [dirty, setDirty] = useState(false)
	const { saving, error, save } = useSave()
	const { finish, leave } = useLeaveGuard({ dirty, saving })

	const submit = async (payload: InvoicePayload) => {
		const done = await save(async () => {
			await invoiceService.update(userId, invoice.id, payload)
			showToast(`Invoice ${invoice.invoice_number} updated for ${customerLabel(invoice.customer)}`)
		})
		void refreshAfter("invoices")
		if (done) finish(leave)
	}

	return (
		<InvoiceForm
			invoice={invoice}
			customer={invoice.customer}
			vehicle={invoice.vehicle}
			initialVatIncluded={invoiceHasVat(invoice.items)}
			saving={saving}
			error={error}
			onDirty={setDirty}
			onSubmit={(payload) => void submit(payload)}
			onBack={leave}
		/>
	)
}
