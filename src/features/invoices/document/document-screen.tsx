import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { View } from "react-native"
import { WebView } from "react-native-webview"

import type { Invoice } from "@/core/types/invoice-types"
import type { Setting } from "@/core/types/setting-types"
import { invoiceFileName } from "@/core/utils/invoice-share"
import { showToast } from "@/core/utils/toast"
import { useBusinessLogo, useInvoice, useSetting } from "@/hooks/queries"
import { useBrand } from "@/theme/brand"
import { colors } from "@/theme/theme"
import { Button, IconButton } from "@/ui/controls"
import { BackHeader, BottomBar, Loading, QueryGate, Screen, StateMessage } from "@/ui/layout"
import { ShareInvoiceSheet } from "../share-invoice-sheet"
import { getDraftPreview } from "./draft-preview"
import { buildInvoiceHtml } from "./invoice-html"
import { createInvoicePdf, documentFonts, printPdf, saveToPhone } from "./invoice-pdf"

/** The A4 page exactly as it is printed. Pinch to zoom. */
function DocumentView({ invoice, company }: { invoice: Invoice; company: Setting }) {
	// without the fonts the phone's own font is used, so the page can still be read
	const fonts = useQuery({ queryKey: ["document-fonts"], queryFn: documentFonts, staleTime: Infinity, gcTime: 0, retry: false })
	// without the logo (none set, or offline) the invoice is printed without it
	const logo = useBusinessLogo()
	const brand = useBrand()
	if (fonts.isPending || logo.isLoading) return <Loading />
	return (
		<View style={{ flex: 1, backgroundColor: "#FFFFFF" }}>
			<WebView
				source={{ html: buildInvoiceHtml(invoice, company, { fonts: fonts.data, target: "screen", logo: logo.data, brand }) }}
				originWhitelist={["about:blank"]}
				javaScriptEnabled={false}
				domStorageEnabled={false}
				allowFileAccess={false}
				setSupportZoom
				setBuiltInZoomControls
				setDisplayZoomControls={false}
				scalesPageToFit
				textZoom={100}
				style={{ flex: 1, backgroundColor: colors.card }}
			/>
		</View>
	)
}

export function InvoiceDocumentScreen({ invoiceId }: { invoiceId: number }) {
	const invoice = useInvoice(invoiceId)
	const setting = useSetting()
	const logo = useBusinessLogo()
	const brand = useBrand()
	const [busy, setBusy] = useState<"" | "print" | "save">("")
	const [sharing, setSharing] = useState(false)

	const run = async (kind: "print" | "save") => {
		if (!invoice.data || !setting.data) return
		setBusy(kind)
		try {
			const file = await createInvoicePdf(invoice.data, setting.data, logo.data, brand)
			if (kind === "print") await printPdf(file)
			else if (await saveToPhone(file, "application/pdf")) showToast(`${invoiceFileName(invoice.data.invoice_number)} saved`)
		} catch {
			showToast(kind === "print" ? "Could not print the invoice. Please try again" : "Could not save the PDF. Please try again", "error")
		} finally {
			setBusy("")
		}
	}

	const ready = Boolean(invoice.data && setting.data)
	const blocking = invoice.data ? setting : invoice
	return (
		<Screen header={<BackHeader title={invoice.data?.invoice_number ?? "Document"} right={ready && invoice.data?.status !== "cancelled" ? <IconButton icon="share" label="Share invoice" onPress={() => setSharing(true)} /> : undefined} />}>
			{invoice.data && setting.data ? (
				<DocumentView invoice={invoice.data} company={setting.data} />
			) : (
				<View style={{ flex: 1 }}>
					<QueryGate query={blocking} notFound="This invoice no longer exists.">
						{() => null}
					</QueryGate>
				</View>
			)}
			<BottomBar>
				<Button kind="outline" icon="download" label="Save PDF" busy={busy === "save"} disabled={!ready || busy !== ""} onPress={() => void run("save")} style={{ flex: 1 }} />
				<Button icon="print" label="Print" busy={busy === "print"} disabled={!ready || busy !== ""} onPress={() => void run("print")} style={{ flex: 1 }} />
			</BottomBar>
			{sharing && invoice.data ? <ShareInvoiceSheet invoice={invoice.data} onClose={() => setSharing(false)} /> : null}
		</Screen>
	)
}

/** How an invoice that is still being typed will look. */
export function InvoicePreviewScreen() {
	const [invoice] = useState(getDraftPreview)
	const setting = useSetting()
	return (
		<Screen header={<BackHeader title="Preview" />}>
			{!invoice ? (
				<StateMessage text="There is nothing to preview." />
			) : setting.data ? (
				<DocumentView invoice={invoice} company={setting.data} />
			) : (
				<QueryGate query={setting}>{() => null}</QueryGate>
			)}
		</Screen>
	)
}
