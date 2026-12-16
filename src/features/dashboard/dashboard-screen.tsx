import { Image } from "expo-image"
import { router } from "expo-router"
import { useMemo } from "react"
import { Pressable, StyleSheet, View } from "react-native"

import { dubaiHour } from "@/core/utils/format"
import { periodLabel, periodRange } from "@/core/utils/period"
import type { PeriodKey } from "@/core/utils/period"
import { useDashboard, useRefreshOnFocus } from "@/hooks/queries"
import { useRemembered } from "@/hooks/use-remembered"
import { useAppSelector } from "@/store/store"
import { Avatar } from "@/ui/controls"
import { QueryGate, Screen, ScrollPage, StaleNotice } from "@/ui/layout"
import { Txt } from "@/ui/text"
import { DashboardSummary } from "./dashboard-summary"
import { FinancialOverview } from "./financial-overview"
import type { PeriodChoice } from "./dashboard-parts"

function greeting(): string {
	const hour = dubaiHour()
	if (hour < 12) return "Good morning"
	return hour < 17 ? "Good afternoon" : "Good evening"
}

export function DashboardScreen() {
	const userName = useAppSelector((state) => state.auth.user?.name ?? "")
	// the period changes the hero and the financial overview; the invoice figures are always all time
	const [period, setPeriod] = useRemembered<PeriodKey>("dashboard:period", "this_month")
	const [from, setFrom] = useRemembered<string>("dashboard:from", "")
	const [to, setTo] = useRemembered<string>("dashboard:to", "")
	const range = useMemo(() => periodRange(period, from, to), [period, from, to])
	const query = useDashboard(range)
	useRefreshOnFocus(query)
	const choice: PeriodChoice = { period, from, to, setPeriod, setFrom, setTo, label: periodLabel(period, range) }

	return (
		<Screen>
			<ScrollPage refresh={query.refetch}>
				<View style={styles.top}>
					<Image source={require("../../../assets/logo.png")} style={styles.logo} contentFit="contain" accessibilityLabel="Cloudhouse Transport" />
					<Pressable accessibilityRole="button" accessibilityLabel="Account and settings" hitSlop={4} onPress={() => router.navigate("/settings")} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
						<Avatar name={userName} dark />
					</Pressable>
				</View>
				<View>
					<Txt v="muted">{greeting()}</Txt>
					<Txt v="title" numberOfLines={1} style={styles.name}>
						{userName.split(" ")[0] || "Dashboard"}
					</Txt>
				</View>
				<StaleNotice query={query} />
				<QueryGate query={query}>
					{() =>
						query.data ? (
							<>
								<DashboardSummary data={query.data} choice={choice} />
								{query.data.expenses ? <FinancialOverview expenses={query.data.expenses} choice={choice} /> : null}
							</>
						) : null
					}
				</QueryGate>
			</ScrollPage>
		</Screen>
	)
}

const styles = StyleSheet.create({
	top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 48 },
	logo: { width: 84, height: 41 },
	name: { fontSize: 28, marginTop: 2 },
})
