import { router } from "expo-router"
import { useMemo } from "react"
import { Pressable, StyleSheet, View } from "react-native"

import { businessHour } from "@/core/utils/format"
import { periodLabel, periodRange } from "@/core/utils/period"
import type { PeriodKey } from "@/core/utils/period"
import { useDashboard, useRefreshOnFocus } from "@/hooks/queries"
import { useRemembered } from "@/hooks/use-remembered"
import { useAppSelector } from "@/store/store"
import { Avatar } from "@/ui/controls"
import { SCREEN_PADDING, TAB_HEADER_HEIGHT } from "@/theme/theme"
import { QueryGate, Screen, ScrollPage, StaleNotice } from "@/ui/layout"
import { Txt } from "@/ui/text"
import type { PeriodChoice } from "./dashboard-parts"
import { Insights } from "./dashboard-insights"
import { RecentCard } from "./dashboard-activity"
import { CollectionCard, DashboardHero } from "./dashboard-summary"

function greeting(): string {
	const hour = businessHour()
	if (hour < 12) return "Good morning"
	return hour < 17 ? "Good afternoon" : "Good evening"
}

/** The account button at the top right of Home, level with the logo. The shell draws it in the logo row, so it stays put while the page slides. */
export function DashboardCorner() {
	const userName = useAppSelector((state) => state.auth.user?.name ?? "")
	return (
		<Pressable accessibilityRole="button" accessibilityLabel="Account and settings" hitSlop={4} onPress={() => router.navigate("/settings")} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
			<Avatar name={userName} dark />
		</Pressable>
	)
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
	const choice: PeriodChoice = {
		period,
		from,
		to,
		setPeriod,
		setFrom,
		setTo,
		label: periodLabel(period, range),
	}

	return (
		<Screen
			header={
				<View style={styles.top}>
					<View style={styles.brand}>
						<View>
							<Txt v="muted">{greeting()}</Txt>
							<Txt v="title" numberOfLines={1} style={styles.name}>
								{userName.split(" ")[0] || "there"}
							</Txt>
						</View>
					</View>
				</View>
			}
		>
			<ScrollPage refresh={query.refetch}>
				<View style={styles.page}>
					<StaleNotice query={query} />
					<QueryGate query={query}>
						{() => {
							const data = query.data
							if (!data) return null
							return (
								<>
									<DashboardHero data={data} choice={choice} />
									<CollectionCard data={data} />
									<RecentCard data={data} />
									<Insights data={data} choice={choice} />
								</>
							)
						}}
					</QueryGate>
				</View>
			</ScrollPage>
		</Screen>
	)
}

const styles = StyleSheet.create({
	page: { gap: 14 },
	top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, height: TAB_HEADER_HEIGHT, paddingHorizontal: SCREEN_PADDING },
	brand: { flex: 1, gap: 8 },
	name: { fontSize: 24, lineHeight: 30 },
})
