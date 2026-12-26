import { QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen } from "@testing-library/react-native"
import { Provider } from "react-redux"

import { settingService } from "@/core/services/settingService"
import { createInvoicePdf } from "@/features/invoices/document/invoice-pdf"
import { ShareInvoiceSheet } from "@/features/invoices/share-invoice-sheet"
import { queryClient } from "@/hooks/query-client"
import { PERMISSIONS } from "@/core/permissions"
import { signedIn, signedOut } from "@/store/auth-slice"
import { store } from "@/store/store"
import { OverlayHost } from "@/ui/overlay"
import { company, makeInvoice } from "./fixtures/invoice"

jest.mock("@/core/services/settingService")
jest.mock("@/features/invoices/document/invoice-pdf", () => ({ createInvoicePdf: jest.fn(), saveToPhone: jest.fn() }))
jest.mock("@/native/share", () => ({ __esModule: true, default: { open: jest.fn(), shareSingle: jest.fn() }, Social: { Whatsapp: "whatsapp" } }))

const show = () =>
	render(
		<Provider store={store}>
			<QueryClientProvider client={queryClient}>
				<OverlayHost notice={null} cover={null}>
					<ShareInvoiceSheet invoice={makeInvoice()} onClose={() => undefined} />
				</OverlayHost>
			</QueryClientProvider>
		</Provider>,
	)
const option = (name: RegExp) => screen.getByRole("button", { name })

beforeEach(() => {
	jest.resetAllMocks()
	jest.mocked(settingService.get).mockResolvedValue(company)
	store.dispatch(signedIn({ id: 1, name: "Owner", email: "owner@example.com", role: "mechanic", permissions: Object.values(PERMISSIONS) }))
})
afterEach(() => {
	queryClient.clear()
	store.dispatch(signedOut())
})

describe("share invoice sheet", () => {
	it("shows the PDF's name and lets every option be used once it is made", async () => {
		jest.mocked(createInvoicePdf).mockResolvedValue({ name: "Invoice-INV-2026-0001.pdf", uri: "file:///x.pdf" } as never)
		await show()
		expect(await screen.findByText("Invoice-INV-2026-0001.pdf")).toBeOnTheScreen()
		for (const name of [/^WhatsApp/, /^Email/, /^Save PDF/, /^Other apps/]) expect(option(name)).not.toBeDisabled()
	})

	it("says why the PDF failed, keeps the PDF options off, and can try again", async () => {
		jest.mocked(createInvoicePdf).mockRejectedValueOnce(new Error("Missing 'WRITE' permission for accessing the file.")).mockResolvedValueOnce({ name: "Invoice-INV-2026-0001.pdf", uri: "file:///x.pdf" } as never)
		await show()
		expect(await screen.findByText("PDF could not be created")).toBeOnTheScreen()
		expect(screen.getByText("Missing 'WRITE' permission for accessing the file.")).toBeOnTheScreen()
		expect(option(/^WhatsApp/)).toBeDisabled()
		expect(option(/^Copy message/)).not.toBeDisabled()
		await fireEvent.press(screen.getByRole("button", { name: "Try again" }))
		expect(await screen.findByText("Invoice-INV-2026-0001.pdf")).toBeOnTheScreen()
		expect(createInvoicePdf).toHaveBeenCalledTimes(2)
	})
})
