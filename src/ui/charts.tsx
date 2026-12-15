import { useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import Svg, { Circle } from "react-native-svg"

import { formatCompact, formatMoney, monthLabel } from "@/core/utils/format"
import { colors, fonts } from "@/theme/theme"
import { Card } from "./layout"
import { Txt } from "./text"

const BAR_HEIGHT = 76

export interface BarSeries {
	label: string
	color: string
}

export interface BarMonth {
	/** YYYY-MM */
	month: string
	/** One amount for each series, in the same order. */
	values: number[]
}

interface PairedBarsProps {
	title: string
	series: BarSeries[]
	months: BarMonth[]
}

/** Two bars for each month. Tapping a month shows its exact amounts; the latest month is shown first. */
export function PairedBars({ title, series, months }: PairedBarsProps) {
	const [picked, setPicked] = useState("")
	const selected = months.find((row) => row.month === picked) ?? months.at(-1)
	const max = Math.max(0, ...months.flatMap((row) => row.values))
	const barHeight = (value: number) => (max > 0 && value > 0 ? Math.max(2, Math.round((value / max) * BAR_HEIGHT)) : 0)
	return (
		<Card>
			<View style={styles.head}>
				<Txt v="section" style={{ flexShrink: 1 }}>
					{title}
				</Txt>
				<View style={styles.legend} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
					{series.map((item) => (
						<View key={item.label} style={styles.legendItem}>
							<View style={[styles.dot, { backgroundColor: item.color }]} />
							<Txt v="caption">{item.label}</Txt>
						</View>
					))}
				</View>
			</View>
			{selected ? (
				<View style={styles.values} accessibilityLiveRegion="polite">
					<Txt v="caption" color={colors.ink} style={{ fontFamily: fonts.bold }}>
						{`${monthLabel(selected.month)} ${selected.month.slice(0, 4)}`}
					</Txt>
					{series.map((item, index) => (
						<Txt key={item.label} v="caption">
							{item.label}{" "}
							<Txt v="caption" color={colors.ink} style={{ fontFamily: fonts.bold }}>
								{formatMoney(selected.values[index])}
							</Txt>
						</Txt>
					))}
				</View>
			) : null}
			<View style={styles.months}>
				{months.map((row) => {
					const active = row.month === selected?.month
					return (
						<Pressable
							key={row.month}
							accessibilityRole="button"
							accessibilityState={{ selected: active }}
							accessibilityLabel={`${monthLabel(row.month)} ${row.month.slice(0, 4)}. ${series.map((item, index) => `${item.label} ${formatMoney(row.values[index])}`).join(". ")}`}
							onPress={() => setPicked(row.month)}
							style={[styles.month, active && { backgroundColor: colors.track }]}
						>
							<View style={styles.bars}>
								{series.map((item, index) => (
									<View key={item.label} style={[styles.bar, { height: barHeight(row.values[index]), backgroundColor: item.color }]} />
								))}
							</View>
							<Txt v="tiny" maxFontSizeMultiplier={1.2} color={active ? colors.ink : colors.textMuted} style={{ fontFamily: active ? fonts.bold : fonts.medium }}>
								{monthLabel(row.month)}
							</Txt>
						</Pressable>
					)
				})}
			</View>
		</Card>
	)
}

export interface ShareRow {
	key: string
	label: string
	amount: number
	color: string
}

interface DonutCardProps {
	title: string
	subtitle: string
	rows: ShareRow[]
	/** Under the total, for example "received". */
	centerLabel: string
	emptyMessage: string
}

const SIZE = 124
const STROKE = 16
const RADIUS = (SIZE - STROKE) / 2
const ROUND = 2 * Math.PI * RADIUS

/** How a total splits into parts. The list beside the ring gives every amount and percentage. */
export function DonutCard({ title, subtitle, rows, centerLabel, emptyMessage }: DonutCardProps) {
	const [picked, setPicked] = useState("")
	const total = rows.reduce((sum, row) => sum + row.amount, 0)
	const share = (amount: number) => (total > 0 ? amount / total : 0)
	const active = rows.find((row) => row.key === picked)
	const slices = rows.map((row, index) => ({ ...row, start: rows.slice(0, index).reduce((sum, other) => sum + share(other.amount), 0) }))
	return (
		<Card>
			<View style={styles.head}>
				<Txt v="section">{title}</Txt>
				<Txt v="caption" align="right" numberOfLines={1} style={{ flexShrink: 1 }}>
					{subtitle}
				</Txt>
			</View>
			{rows.length === 0 ? (
				<Txt v="muted" align="center" style={{ paddingVertical: 24 }}>
					{emptyMessage}
				</Txt>
			) : (
				<View style={styles.donutBody}>
					<View accessible accessibilityRole="image" accessibilityLabel={`${title}. ${formatMoney(total)} ${centerLabel}`} style={styles.donut}>
						<Svg width={SIZE} height={SIZE}>
							<Circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" stroke={colors.track} strokeWidth={STROKE} />
							{slices.map((slice) =>
								slice.amount > 0 ? (
									<Circle
										key={slice.key}
										cx={SIZE / 2}
										cy={SIZE / 2}
										r={RADIUS}
										fill="none"
										stroke={slice.color}
										strokeWidth={STROKE}
										strokeDasharray={[share(slice.amount) * ROUND, ROUND]}
										strokeDashoffset={-slice.start * ROUND}
										opacity={active && active.key !== slice.key ? 0.25 : 1}
										transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
									/>
								) : null,
							)}
						</Svg>
						<View style={styles.center}>
							<Txt v="amountS" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1}>
								{formatCompact(active?.amount ?? total)}
							</Txt>
							<Txt v="tiny" numberOfLines={1} maxFontSizeMultiplier={1.1}>
								{active ? `${Math.round(share(active.amount) * 100)}%` : centerLabel}
							</Txt>
						</View>
					</View>
					<View style={{ flex: 1 }}>
						{rows.map((row) => {
							const percent = `${Math.round(share(row.amount) * 100)}%`
							return (
								<Pressable
									key={row.key}
									accessibilityRole="button"
									accessibilityState={{ selected: active?.key === row.key }}
									accessibilityLabel={`${row.label}, ${formatMoney(row.amount)}, ${percent}`}
									onPress={() => setPicked(picked === row.key ? "" : row.key)}
									style={[styles.share, active?.key === row.key && { backgroundColor: colors.track }]}
								>
									<View style={[styles.dot, { backgroundColor: row.color }]} />
									<View style={{ flex: 1 }}>
										<Txt v="label" numberOfLines={1}>
											{row.label}
										</Txt>
										<Txt v="caption" numberOfLines={1}>
											{formatMoney(row.amount)}
										</Txt>
									</View>
									<Txt v="amountS">{percent}</Txt>
								</Pressable>
							)
						})}
					</View>
				</View>
			)}
		</Card>
	)
}

const styles = StyleSheet.create({
	head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
	legend: { flexDirection: "row", gap: 12 },
	legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
	dot: { width: 8, height: 8, borderRadius: 4 },
	values: { flexDirection: "row", flexWrap: "wrap", columnGap: 10, rowGap: 2, marginTop: 10 },
	months: { flexDirection: "row", justifyContent: "space-between", marginTop: 10 },
	month: { minWidth: 44, alignItems: "center", gap: 6, paddingHorizontal: 6, paddingTop: 6, paddingBottom: 4, borderRadius: 10 },
	bars: { flexDirection: "row", alignItems: "flex-end", gap: 3, height: BAR_HEIGHT },
	bar: { width: 10, borderTopLeftRadius: 4, borderTopRightRadius: 4, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 },
	donutBody: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 12 },
	donut: { width: SIZE, height: SIZE },
	center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", paddingHorizontal: STROKE + 6 },
	share: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 6, borderRadius: 10 },
})
