import { Tabs } from "expo-router/js-tabs"

import { PERMISSIONS } from "@/core/permissions"
import { usePermission } from "@/hooks/use-session"
import { colors } from "@/theme/theme"
import { TabBar } from "@/ui/tab-bar"

export default function TabsLayout() {
	const dashboard = usePermission(PERMISSIONS.dashboardView)
	const customers = usePermission(PERMISSIONS.customerView)
	const invoices = usePermission(PERMISSIONS.invoiceView)
	const allExpenses = usePermission(PERMISSIONS.expenseViewAll)
	const ownExpenses = usePermission(PERMISSIONS.expenseViewOwn)
	return (
		<Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.ground } }}>
			<Tabs.Protected guard={dashboard}>
				<Tabs.Screen name="index" options={{ title: "Dashboard" }} />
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
	)
}
