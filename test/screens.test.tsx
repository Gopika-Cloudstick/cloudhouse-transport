import { QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native"
import { AxiosError } from "axios"
import type { ReactNode } from "react"
import { Provider } from "react-redux"

import { emptyLine } from "@/core/rules/invoice-rules"
import type { Invoice } from "@/core/types/invoice-types"
import { authService } from "@/core/services/authService"
import { bankService } from "@/core/services/bankService"
import { devtoolsService } from "@/core/services/devtoolsService"
import { invoiceService } from "@/core/services/invoiceService"
import { paymentService } from "@/core/services/paymentService"
import { SignInScreen } from "@/features/auth/sign-in-screen"
import { SupportFrame } from "@/features/auth/support-banner"
import { DeveloperScreen } from "@/features/settings/developer-screen"
import { Text } from "react-native"
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context"
import { InvoiceDetailScreen } from "@/features/invoices/invoice-detail-screen"
import { InvoiceForm } from "@/features/invoices/invoice-form"
import { InvoiceRow } from "@/features/invoices/invoice-row"
import { ItemSheet } from "@/features/invoices/item-sheet"
import { PaymentSheet } from "@/features/payments/payment-sheet"
import { queryClient } from "@/hooks/query-client"
import { PERMISSIONS } from "@/core/permissions"
import { signedIn, signedOut } from "@/store/auth-slice"
import { store } from "@/store/store"
import { ConfirmHost, ToastHost } from "@/ui/hosts"
import { OverlayHost } from "@/ui/overlay"
import { makeInvoice } from "./fixtures/invoice"

jest.mock("@/core/services/authService")
jest.mock("@/core/services/bankService")
jest.mock("@/core/services/devtoolsService")
jest.mock("@/core/services/invoiceService")
jest.mock("@/core/services/paymentService")
jest.mock("@/features/invoices/share-invoice-sheet", () => ({ ShareInvoiceSheet: () => null }))

const show = (node: ReactNode) =>
	render(
		<Provider store={store}>
			<QueryClientProvider client={queryClient}>
				<OverlayHost notice={<ToastHost />} cover={null}>
					{node}
					<ConfirmHost />
				</OverlayHost>
			</QueryClientProvider>
		</Provider>,
	)
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }))
const noReply = () => new AxiosError("timeout", "ECONNABORTED")

beforeEach(() => {
	jest.resetAllMocks()
	jest.mocked(bankService.list).mockResolvedValue([])
	store.dispatch(signedIn({ id: 1, name: "Owner", email: "owner@example.com", role: "mechanic", permissions: Object.values(PERMISSIONS) }))
})
afterEach(() => {
	queryClient.clear()
	store.dispatch(signedOut())
})

describe("sign in", () => {
	it("checks the fields before asking the server", async () => {
		await show(<SignInScreen />)
		await press("Sign in")
		expect(screen.getByText("Email is required")).toBeOnTheScreen()
		expect(screen.getByText("Password is required")).toBeOnTheScreen()
		expect(authService.login).not.toHaveBeenCalled()
	})
	// heights as on a phone, in the order the layout reports them: brand block, tagline and chips, form column, page
	const layOut = async (viewport: number) => {
		const at = (id: string, layout: { y?: number; height: number }) =>
			fireEvent(screen.getByTestId(id), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 400, ...layout } } })
		await at("sign-in-brand", { y: 57, height: 176 })
		await at("sign-in-extras", { height: 158 })
		await at("sign-in-form", { height: 410 })
		await at("sign-in-page", { height: viewport })
	}
	it("keeps the tagline when everything fits on the screen", async () => {
		await show(<SignInScreen />)
		// 233 + 158 + 36 header, 32 + 410 + 28 sheet = 897
		await layOut(912)
		expect(screen.getByText(/in one place/)).toBeOnTheScreen()
	})
	it("drops the tagline on a short screen instead of scrolling", async () => {
		await show(<SignInScreen />)
		await layOut(740)
		expect(screen.queryByText(/in one place/)).toBeNull()
		expect(screen.getByLabelText("Email")).toBeOnTheScreen()
	})
	it("leaves the header alone if the window shrinks for the keyboard", async () => {
		await show(<SignInScreen />)
		await layOut(912)
		await fireEvent(screen.getByTestId("sign-in-page"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 560 } } })
		expect(screen.getByText(/in one place/)).toBeOnTheScreen()
	})
	it("shows the server's message", async () => {
		const refused = new AxiosError("refused")
		refused.response = { status: 401, data: { error: "Invalid email or password" } } as AxiosError["response"]
		jest.mocked(authService.login).mockRejectedValue(refused)
		await show(<SignInScreen />)
		await fireEvent.changeText(screen.getByLabelText("Email"), "admin@example.com")
		await fireEvent.changeText(screen.getByLabelText("Password"), "wrong")
		await press("Sign in")
		expect(await screen.findByText("Invalid email or password")).toBeOnTheScreen()
	})
	it("offers support sign-in with a one-time code, checked before the server is asked", async () => {
		const refused = new AxiosError("refused")
		refused.response = {
			status: 401,
			data: { error: "This code is not valid or has expired" },
		} as AxiosError["response"]
		jest.mocked(authService.supportLogin).mockRejectedValue(refused)
		await show(<SignInScreen />)
		await press("Support sign-in")
		expect(screen.getByText(/For CloudHouse support staff/)).toBeOnTheScreen()
		await press("Start support session")
		expect(screen.getByText("Enter the 8-character code from the CloudHouse console")).toBeOnTheScreen()
		expect(authService.supportLogin).not.toHaveBeenCalled()
		await fireEvent.changeText(screen.getByLabelText("Support code"), "abcd-2345")
		await press("Start support session")
		expect(authService.supportLogin).toHaveBeenCalledWith("abcd2345")
		expect(await screen.findByText("This code is not valid or has expired")).toBeOnTheScreen()
		await press("Back to normal sign-in")
		expect(screen.getByLabelText("Password")).toBeOnTheScreen()
	})
})

describe("subscription reminder", () => {
	it("shows while the subscription is past due, and not otherwise", async () => {
		const subscription = {
			status: "past_due" as const,
			period_end: "2026-12-20",
			grace_ends: "2026-12-27",
		}
		store.dispatch(
			signedIn({
				id: 1,
				name: "Owner",
				email: "owner@example.com",
				role: "mechanic",
				permissions: [],
				subscription,
			}),
		)
		await show(
			<SupportFrame>
				<Text>Inside</Text>
			</SupportFrame>,
		)
		expect(screen.getByTestId("billing-banner")).toBeOnTheScreen()
		expect(screen.getByText(/payment is overdue/)).toBeOnTheScreen()
		expect(screen.queryByTestId("support-banner")).toBeNull()
		expect(screen.getByText("Inside")).toBeOnTheScreen()
	})
	it("is not shown for an active subscription", async () => {
		const subscription = {
			status: "active" as const,
			period_end: "2027-01-20",
			grace_ends: "2027-01-27",
		}
		store.dispatch(
			signedIn({
				id: 1,
				name: "Owner",
				email: "owner@example.com",
				role: "mechanic",
				permissions: [],
				subscription,
			}),
		)
		await show(
			<SupportFrame>
				<Text>Inside</Text>
			</SupportFrame>,
		)
		expect(screen.queryByTestId("billing-banner")).toBeNull()
	})
})

describe("support banner", () => {
	it("is not there in a normal session", async () => {
		await show(
			<SupportFrame>
				<Text>Inside</Text>
			</SupportFrame>,
		)
		expect(screen.queryByTestId("support-banner")).toBeNull()
		expect(screen.getByText("Inside")).toBeOnTheScreen()
	})
	it("is shown on every signed-in screen during a support session", async () => {
		store.dispatch(
			signedIn({
				id: 1,
				name: "Owner",
				email: "owner@example.com",
				role: "mechanic",
				permissions: [],
				impersonation: {
					id: 5,
					admin_name: "Ops Person",
					admin_email: "ops@cloudhouse.test",
					mode: "read",
					expires_at: "2026-12-22T11:00:00Z",
				},
			}),
		)
		// on a phone with a status bar, the banner takes the top edge and the screen below starts right under it
		const Inside = () => <Text>Inside · top {useSafeAreaInsets().top}</Text>
		await show(
			<SafeAreaInsetsContext.Provider value={{ top: 24, right: 0, bottom: 0, left: 0 }}>
				<SupportFrame>
					<Inside />
				</SupportFrame>
			</SafeAreaInsetsContext.Provider>,
		)
		expect(screen.getByText("Inside · top 0")).toBeOnTheScreen()
		expect(screen.getByTestId("support-banner")).toHaveStyle({
			paddingTop: 32,
		})
		expect(screen.getByText(/Support session · read-only/)).toBeOnTheScreen()
		expect(screen.getByText(/Ops Person \(CloudHouse\) is signed in as Owner/)).toBeOnTheScreen()
		expect(screen.getByRole("button", { name: "End support session" })).toBeOnTheScreen()
	})
})

describe("record payment", () => {
	it("records the full balance", async () => {
		const onClose = jest.fn()
		await show(<PaymentSheet invoice={makeInvoice()} onClose={onClose} />)
		await press("Record payment · AED 205.00")
		await waitFor(() => expect(onClose).toHaveBeenCalled())
		expect(paymentService.create).toHaveBeenCalledWith(1, 7, expect.objectContaining({ amount: 205, mode: "Bank Transfer" }))
	})
	it("does not accept more than the balance", async () => {
		await show(<PaymentSheet invoice={makeInvoice()} onClose={jest.fn()} />)
		await fireEvent.press(screen.getByRole("radio", { name: "Partial payment" }))
		await fireEvent.changeText(screen.getByLabelText("Amount (AED)"), "300")
		expect(screen.getByText("Amount cannot be more than the balance due (AED 205.00)")).toBeOnTheScreen()
		expect(screen.getByRole("button", { name: "Record payment" })).toBeDisabled()
	})
	it("never records twice when the server's answer is lost", async () => {
		const onClose = jest.fn()
		jest.mocked(paymentService.create).mockRejectedValue(noReply())
		await show(<PaymentSheet invoice={makeInvoice()} onClose={onClose} />)
		await press("Record payment · AED 205.00")
		expect(await screen.findByText(/could not confirm whether this was saved/)).toBeOnTheScreen()
		expect(screen.getByRole("button", { name: /^Record payment/ })).toBeDisabled()
		jest.mocked(invoiceService.getById).mockResolvedValue(makeInvoice({ paid_amount: 205, status: "paid" }))
		await press("Check the invoice")
		await waitFor(() => expect(onClose).toHaveBeenCalled())
		expect(paymentService.create).toHaveBeenCalledTimes(1)
	})
	it("can be recorded again once the check shows that nothing was saved", async () => {
		jest.mocked(paymentService.create).mockRejectedValueOnce(noReply())
		jest.mocked(invoiceService.getById).mockResolvedValue(makeInvoice())
		await show(<PaymentSheet invoice={makeInvoice()} onClose={jest.fn()} />)
		await press("Record payment · AED 205.00")
		await screen.findByText(/could not confirm/)
		await press("Check the invoice")
		await waitFor(() => expect(screen.getByRole("button", { name: /^Record payment/ })).toBeEnabled())
	})
})

describe("item editor", () => {
	it("shows live amounts and refuses a third decimal", async () => {
		const onSave = jest.fn()
		await show(<ItemSheet isNew vatIncluded line={emptyLine(true)} onSave={onSave} onRemove={jest.fn()} onClose={jest.fn()} />)
		await fireEvent.changeText(screen.getByLabelText("Description"), "Trip")
		await fireEvent.changeText(screen.getByLabelText("Unit price (AED)"), "43.505")
		await press("Add item")
		expect(screen.getByText("At most 2 decimal places")).toBeOnTheScreen()
		await fireEvent.changeText(screen.getByLabelText("Unit price (AED)"), "43.5")
		expect(screen.getByText("AED 2.18")).toBeOnTheScreen()
		await press("Make the amount negative")
		await press("Add item")
		expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ description: "Trip", unit_price: "-43.5" }))
	})
})

describe("invoice deductions", () => {
	const { customer, vehicle } = makeInvoice()
	it("adds, edits and removes a deduction through the editor, like an item", async () => {
		await show(<InvoiceForm invoice={makeInvoice()} customer={customer!} vehicle={vehicle!} initialVatIncluded saving={false} error="" onSubmit={jest.fn()} onCheck={jest.fn()} onDirty={jest.fn()} onBack={jest.fn()} />)
		await press("Add deduction")
		// the sheet's own button has the same label as the one that opened it
		const save = () => fireEvent.press(screen.getAllByRole("button", { name: "Add deduction" }).at(-1)!)
		await save()
		expect(screen.getByText("Description is required")).toBeOnTheScreen()
		expect(screen.getByText("Enter an amount above 0")).toBeOnTheScreen()
		await fireEvent.changeText(screen.getByLabelText("Description"), "  Advance ")
		await fireEvent.changeText(screen.getByLabelText("Amount (AED)"), "5")
		await save()
		expect(screen.queryByLabelText("Amount (AED)")).toBeNull()
		expect(screen.getByText("1. Advance")).toBeOnTheScreen()

		await fireEvent.press(screen.getByText("1. Advance"))
		await fireEvent.changeText(screen.getByLabelText("Amount (AED)"), "8")
		await press("Save deduction")
		expect(screen.getAllByText("− AED 8.00").length).toBeGreaterThan(0)

		await fireEvent.press(screen.getByText("1. Advance"))
		await press("Remove")
		expect(screen.queryByText("1. Advance")).toBeNull()
	})
})

describe("invoice page", () => {
	it("shows the invoice and only the actions that apply", async () => {
		jest.mocked(invoiceService.getById).mockResolvedValue(makeInvoice({ status: "partial", paid_amount: 5 }))
		await show(<InvoiceDetailScreen invoiceId={7} />)
		expect(await screen.findByText("Partially paid")).toBeOnTheScreen()
		await press("More actions")
		expect(screen.queryByText("Edit invoice")).toBeNull()
		expect(screen.getByText("Close invoice")).toBeOnTheScreen()
		expect(screen.getByText("Cancel invoice")).toBeOnTheScreen()
	})
	it("asks before deleting", async () => {
		jest.mocked(invoiceService.getById).mockResolvedValue(makeInvoice())
		await show(<InvoiceDetailScreen invoiceId={7} />)
		await screen.findByText("Unpaid")
		await press("More actions")
		await press("Delete")
		expect(screen.getByText("Delete invoice INV-2026-0001? This cannot be undone.")).toBeOnTheScreen()
		await press("Cancel")
		expect(invoiceService.remove).not.toHaveBeenCalled()
	})
})

describe("due date", () => {
	const { customer, vehicle } = makeInvoice()
	const form = (invoice?: Invoice) =>
		show(<InvoiceForm invoice={invoice} customer={customer!} vehicle={vehicle!} initialVatIncluded saving={false} error="" onSubmit={jest.fn()} onCheck={jest.fn()} onDirty={jest.fn()} onBack={jest.fn()} />)
	it("is empty on a new invoice", async () => {
		await form()
		expect(screen.getByLabelText("Due date, Invoice on due")).toBeOnTheScreen()
	})
	it("shows the one that was given when editing", async () => {
		await form(makeInvoice({ due_date: "2026-12-31T00:00:00Z" }))
		expect(screen.getByLabelText("Due date, 31 Dec 2026")).toBeOnTheScreen()
	})
	it("reads Invoice on due on the invoice page without one, and payment can be collected", async () => {
		jest.mocked(invoiceService.getById).mockResolvedValue(makeInvoice({ due_date: null }))
		await show(<InvoiceDetailScreen invoiceId={7} />)
		expect((await screen.findAllByText("Invoice on due")).length).toBe(2)
		expect(screen.getByRole("button", { name: /Record payment/ })).toBeEnabled()
	})
	it("shows the given date on the invoice page", async () => {
		jest.mocked(invoiceService.getById).mockResolvedValue(makeInvoice({ due_date: "2026-12-31T00:00:00Z" }))
		await show(<InvoiceDetailScreen invoiceId={7} />)
		expect(await screen.findByText("Due 31 Dec 2026")).toBeOnTheScreen()
		expect(screen.queryByText("Invoice on due")).toBeNull()
	})
	it("is told apart in lists", async () => {
		await show(<><InvoiceRow first byNumber invoice={makeInvoice({ due_date: null })} /><InvoiceRow first={false} byNumber invoice={makeInvoice({ id: 8, due_date: "2026-12-31T00:00:00Z" })} /></>)
		expect(screen.getByText(/^Invoice on due · Balance/)).toBeOnTheScreen()
		expect(screen.getByText(/^Due 31 Dec 2026 · Balance/)).toBeOnTheScreen()
	})
})

describe("developer tools", () => {
	it("opens only with the DevTools PIN from the console, then checks the server", async () => {
		jest.mocked(devtoolsService.verifyPin).mockRejectedValueOnce(new AxiosError("no", "ERR_BAD_REQUEST", undefined, undefined, { status: 403, data: { error: "Incorrect PIN" } } as never))
		await show(<DeveloperScreen />)
		const field = screen.getByLabelText("DevTools PIN")
		await fireEvent.changeText(field, "12a4567")
		expect(field.props.value).toBe("124567")
		await press("Unlock")
		await waitFor(() => expect(screen.getByText("Incorrect PIN")).toBeOnTheScreen())
		expect(screen.queryByText("Server address")).toBeNull()

		jest.mocked(devtoolsService.verifyPin).mockResolvedValueOnce(true)
		jest.mocked(authService.session).mockResolvedValueOnce({ id: 1 } as never)
		await fireEvent.changeText(screen.getByLabelText("DevTools PIN"), "482913")
		await press("Unlock")
		await waitFor(() => expect(screen.getByText("Server address")).toBeOnTheScreen())
		expect(devtoolsService.verifyPin).toHaveBeenLastCalledWith("482913")
		await press("Check server connection")
		await waitFor(() => expect(screen.getByText(/The server answered in \d+ ms/)).toBeOnTheScreen())
		expect(authService.session).toHaveBeenCalledWith(1)
	})
})
