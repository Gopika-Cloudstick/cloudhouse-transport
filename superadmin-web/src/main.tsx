import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { BrowserRouter } from "react-router-dom"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { App } from "./App"
import { SessionProvider } from "./auth/session"
import { Toaster } from "./ui/toast"
// the shared CloudHouse console kit first (frame, palette, controls), then the Transport additions
import "./kit/styles/superadmin.css"
import "./kit/styles/parts.css"
import "./kit/styles/branding-step.css"
import "./styles.css"

const queryClient = new QueryClient({
	defaultOptions: {
		queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15_000 },
	},
})

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<QueryClientProvider client={queryClient}>
			<BrowserRouter>
				<SessionProvider>
					<App />
					<Toaster />
				</SessionProvider>
			</BrowserRouter>
		</QueryClientProvider>
	</StrictMode>,
)
