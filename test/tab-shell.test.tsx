import { QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen } from "@testing-library/react-native"
import type { ReactNode } from "react"
import { Text } from "react-native"
import { Provider } from "react-redux"

import { queryClient } from "@/hooks/query-client"
import { store } from "@/store/store"
import { TabShell } from "@/ui/tab-shell"
import type { ShellPage } from "@/ui/tab-shell"

// swiping is not what these tests check
jest.mock("react-native-gesture-handler", () => ({ GestureDetector: ({ children }: { children: ReactNode }) => children, usePanGesture: () => ({}) }))

const page = (key: string, more: Partial<ShellPage> = {}): ShellPage => ({ key, title: key, icon: "invoices", render: () => <Text>{`${key} body`}</Text>, ...more })

async function show(pages: ShellPage[]) {
	// the logo at the top reads the business from the store
	await render(
		<Provider store={store}>
			<QueryClientProvider client={queryClient}>
				<TabShell pages={pages} index={0} onSelect={jest.fn()} />
			</QueryClientProvider>
		</Provider>,
	)
	await fireEvent(screen.getByTestId("tab-stage"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 700 } } })
}
afterEach(() => queryClient.clear())

const fades = () => screen.queryAllByTestId("top-fade", { includeHiddenElements: true })

it("leaves the fade off a page that asks for none, and keeps it on the others", async () => {
	await show([page("home", { noTopFade: true }), page("invoices")])
	expect(screen.getByText("home body")).toBeOnTheScreen()
	expect(fades()).toHaveLength(1)
})

it("draws no fade at all when the only page asks for none", async () => {
	await show([page("home", { noTopFade: true })])
	expect(screen.getByText("home body")).toBeOnTheScreen()
	expect(fades()).toHaveLength(0)
})
