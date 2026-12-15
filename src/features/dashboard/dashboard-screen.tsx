import { router } from "expo-router"
import { useMemo } from "react"
import { Pressable } from "react-native"

import { dubaiHour } from "@/core/utils/format"
import { periodLabel, periodRange } from "@/core/utils/period"
import type { PeriodKey } from "@/core/utils/period"
import { useDashboard, useRefreshOnFocus } from "@/hooks/queries"
import { useRemembered } from "@/hooks/use-remembered"
import { useAppSelector } from "@/store/store"
import { Avatar } from "@/ui/controls"
import { QueryGate, Screen, ScrollPage, StaleNotice, TabTitle } from "@/ui/layout"
import { DashboardSummary } from "./dashboard-summary"
import { FinancialOverview } from "./financial-overview"

function greeting(): string {
	const hour = dubaiHour()
	if (hour < 12) return "Good morning"
	return hour < 17 ? "Good afternoon" : "Good evening"
}

export function DashboardScreen() {
	const userName = useAppSelector((state) => state.auth.user?.name ?? "")
	// "All time" at first, like the web dashboard; the period only changes the financial overview
	const [period, setPeriod] = useRemembered<PeriodKey>("dashboard:period", "all")
	const [from, setFrom] = useRemembered<string>("dashboard:from", "")
	const [to, setTo] = useRemembered<string>("dashboard:to", "")
	const range = useMemo(() => periodRange(period, from, to), [period, from, to])
	const query = useDashboard(range)
	useRefreshOnFocus(query)

	return (
		<Screen>
			<ScrollPage refresh={query.refetch}>
				<TabTitle
					over={greeting()}
					title="Dashboard"
					right={
						<Pressable accessibilityRole="button" accessibilityLabel="Account and settings" onPress={() => router.navigate("/settings")} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
							<Avatar name={userName} dark />
						</Pressable>
					}
				/>
				<StaleNotice query={query} />
				<QueryGate query={query}>
					{() =>
						query.data ? (
							<>
								<DashboardSummary data={query.data} />
								{query.data.expenses ? <FinancialOverview expenses={query.data.expenses} choice={{ period, from, to, setPeriod, setFrom, setTo, label: periodLabel(period, range) }} /> : null}
							</>
						) : null
					}
				</QueryGate>
			</ScrollPage>
		</Screen>
	)
}
