import { useLocalSearchParams } from "expo-router"

import { InvoiceEditScreen } from "@/features/invoices/invoice-edit-screen"

export default function InvoiceRoute() {
	const { invoiceId } = useLocalSearchParams<{ invoiceId: string }>()
	return <InvoiceEditScreen invoiceId={Number(invoiceId)} />
}
