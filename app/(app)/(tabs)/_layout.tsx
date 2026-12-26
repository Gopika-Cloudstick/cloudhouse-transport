import { router, usePathname } from "expo-router"
import { Tabs } from "expo-router/js-tabs"
import { useState } from "react"
import { View } from "react-native"

import { PERMISSIONS } from "@/core/permissions"
import { CustomersScreen } from "@/features/customers/customers-screen"
import { DashboardCorner, DashboardScreen } from "@/features/dashboard/dashboard-screen"
import { ExpenseListScreen } from "@/features/expenses/expense-list-screen"
import { InvoiceListScreen } from "@/features/invoices/invoice-list-screen"
import { SettingsScreen } from "@/features/settings/settings-screen"
import { usePermission } from "@/hooks/use-session"
import { colors } from "@/theme/theme"
import { TabShell } from "@/ui/tab-shell"
import type { ShellPage } from "@/ui/tab-shell"

type TabPath = "/" | "/customers" | "/invoices" | "/expenses" | "/settings"
type TabPage = ShellPage & { path: TabPath }

export default function TabsLayout() {
	const dashboard = usePermission(PERMISSIONS.dashboardView)
	const customers = usePermission(PERMISSIONS.customerView)
	const invoices = usePermission(PERMISSIONS.invoiceView)
	const allExpenses = usePermission(PERMISSIONS.expenseViewAll)
	const ownExpenses = usePermission(PERMISSIONS.expenseViewOwn)

	const all: (TabPage & { allowed: boolean })[] = [
		{ key: "index", path: "/", title: "Home", icon: "dashboard", corner: () => <DashboardCorner />, noTopFade: true, allowed: dashboard, render: () => <DashboardScreen /> },
		{ key: "customers", path: "/customers", title: "Customers", icon: "customers", allowed: customers, render: () => <CustomersScreen /> },
		{ key: "invoices", path: "/invoices", title: "Invoices", icon: "invoices", allowed: invoices, render: () => <InvoiceListScreen /> },
		{ key: "expenses", path: "/expenses", title: "Expenses", icon: "expenses", allowed: allExpenses || ownExpenses, render: () => <ExpenseListScreen /> },
		{ key: "settings", path: "/settings", title: "Settings", icon: "filter", allowed: true, render: () => <SettingsScreen /> },
	]
	const pages = all.filter((page) => page.allowed)

	// The router stays the source of truth for which tab is open; the pager follows it and reports a swipe by navigating.
	const pathname = usePathname()
	const found = pages.findIndex((page) => page.path === pathname)
	// on a screen above the tabs (an invoice, say) the pathname is not a tab: keep the last one
	const [last, setLast] = useState(0)
	if (found >= 0 && found !== last) setLast(found)
	const index = found >= 0 ? found : Math.min(last, Math.max(0, pages.length - 1))

	return (
		<View style={{ flex: 1, backgroundColor: colors.ground }}>
			{/* Holds the tab routes (permissions, redirects, back history) without drawing them: the pager below draws the pages. */}
			<View style={{ height: 0, overflow: "hidden" }}>
				<Tabs tabBar={() => null} screenOptions={{ headerShown: false }}>
					<Tabs.Protected guard={dashboard}>
						<Tabs.Screen name="index" options={{ title: "Home" }} />
					</Tabs.Protected>
					<Tabs.Protected guard={customers}>
						<Tabs.Screen name="customers" options={{ title: "Customers" }} />
					</Tabs.Protected>
					<Tabs.Protected guard={invoices}>
						<Tabs.Screen name="invoices" options={{ title: "Invoices" }} />
					</Tabs.Protected>
					<Tabs.Protected guard={allExpenses || ownExpenses}>
						<Tabs.Screen name="expenses" options={{ title: "Expenses" }} />
					</Tabs.Protected>
					<Tabs.Screen name="settings" options={{ title: "Settings" }} />
				</Tabs>
			</View>
			<TabShell
				pages={pages}
				index={index}
				onSelect={(next) => {
					if (next !== index && pages[next]) router.navigate(pages[next].path)
				}}
			/>
		</View>
	)
}
