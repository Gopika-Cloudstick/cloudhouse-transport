import { Navigate, Route, Routes } from "react-router-dom"
import { RequireAuth } from "./auth/RequireAuth"
import { Shell } from "./layout/Shell"
import { LoginPage } from "./pages/LoginPage"
import { DashboardPage } from "./pages/DashboardPage"
import { BusinessesPage } from "./pages/BusinessesPage"
import { CreateBusinessPage } from "./pages/CreateBusinessPage"
import { BusinessDetailPage } from "./pages/BusinessDetailPage"
import { ActivityPage } from "./pages/ActivityPage"
import { AccountPage } from "./pages/AccountPage"
import { PlansPage } from "./pages/billing/PlansPage"
import { SupportSessionsPage } from "./pages/support/SupportSessions"
import { EmptyState } from "./ui/Feedback"

export function App() {
	return (
		<Routes>
			<Route path="/login" element={<LoginPage />} />
			<Route
				element={
					<RequireAuth>
						<Shell />
					</RequireAuth>
				}
			>
				<Route index element={<BusinessesPage />} />
				<Route path="overview" element={<DashboardPage />} />
				<Route path="businesses" element={<Navigate to="/" replace />} />
				<Route path="businesses/new" element={<CreateBusinessPage />} />
				<Route path="businesses/:id" element={<BusinessDetailPage />} />
				<Route path="activity" element={<ActivityPage />} />
				<Route path="support" element={<SupportSessionsPage />} />
				<Route path="plans" element={<PlansPage />} />
				<Route path="account" element={<AccountPage />} />
				<Route path="*" element={<EmptyState title="Page not found">Use the menu to continue.</EmptyState>} />
			</Route>
		</Routes>
	)
}
