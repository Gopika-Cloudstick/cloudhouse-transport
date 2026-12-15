import { useLocalSearchParams } from "expo-router"

import { InvoiceDetailScreen } from "@/features/invoices/invoice-detail-screen"

export default function InvoiceRoute() {
	const { invoiceId } = useLocalSearchParams<{ invoiceId: string }>()
	return <InvoiceDetailScreen invoiceId={Number(invoiceId)} />
}
