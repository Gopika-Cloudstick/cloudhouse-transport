import type { ReactElement } from "react"
import { render } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { SessionProvider } from "../auth/session"
import { Toaster } from "../ui/toast"

export function renderPage(element: ReactElement, { path = "/", route = "/" }: { path?: string; route?: string } = {}) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
	return render(
		<QueryClientProvider client={client}>
			<MemoryRouter initialEntries={[route]}>
				<SessionProvider>
					<Routes>
						<Route path={path} element={element} />
						<Route path="/login" element={<div>login page</div>} />
						<Route path="/" element={<div>home page</div>} />
					</Routes>
					<Toaster />
				</SessionProvider>
			</MemoryRouter>
		</QueryClientProvider>,
	)
}
