import { useLocalSearchParams } from "expo-router"

import { InvoiceDocumentScreen } from "@/features/invoices/document/document-screen"

export default function InvoiceRoute() {
	const { invoiceId } = useLocalSearchParams<{ invoiceId: string }>()
	return <InvoiceDocumentScreen invoiceId={Number(invoiceId)} />
}
