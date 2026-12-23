import { Navigate, Route, Routes } from "react-router-dom"
import { RequireAuth } from "./auth/RequireAuth"
import { Shell } from "./layout/Shell"
import { LoginPage } from "./pages/LoginPage"
import { BusinessesPage } from "./pages/BusinessesPage"
import { BusinessDetailPage } from "./pages/BusinessDetailPage"
import { ActivityPage } from "./pages/ActivityPage"
import { AccountPage } from "./pages/AccountPage"
import { PlansPage } from "./pages/billing/PlansPage"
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
				<Route path="businesses" element={<Navigate to="/" replace />} />
				{/* pages that no longer exist: old links and bookmarks land on Businesses */}
				<Route path="overview" element={<Navigate to="/" replace />} />
				<Route path="support" element={<Navigate to="/" replace />} />
				<Route path="businesses/new" element={<Navigate to="/" replace />} />
				<Route path="businesses/:id" element={<BusinessDetailPage />} />
				<Route path="activity" element={<ActivityPage />} />
				<Route path="plans" element={<PlansPage />} />
				<Route path="account" element={<AccountPage />} />
				<Route path="*" element={<EmptyState title="Page not found">Use the menu to continue.</EmptyState>} />
			</Route>
		</Routes>
	)
}
