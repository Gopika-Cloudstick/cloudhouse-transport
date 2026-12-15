import { useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"

import { formatDate, todayInput } from "@/core/utils/format"
import { colors } from "@/theme/theme"
import { Button, IconButton } from "./controls"
import { Sheet } from "./sheet"
import { Txt } from "./text"

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
const pad = (value: number) => String(value).padStart(2, "0")

interface Props {
	title: string
	/** Dates are YYYY-MM-DD text everywhere, so the phone's time zone cannot move them. */
	value: string
	min?: string
	max?: string
	clearable?: boolean
	onPick: (value: string) => void
	onClose: () => void
}

export function CalendarSheet({ title, value, min = "", max = "", clearable, onPick, onClose }: Props) {
	const today = todayInput()
	const start = value || (max && today > max ? max : min && today < min ? min : today)
	const [year, setYear] = useState(Number(start.slice(0, 4)))
	const [month, setMonth] = useState(Number(start.slice(5, 7)))
	const [pickingMonth, setPickingMonth] = useState(false)

	const key = `${year}-${pad(month)}`
	const allowed = (date: string) => (!min || date >= min) && (!max || date <= max)
	const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
	const blanks = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7
	const cells = [...Array.from({ length: blanks }, () => 0), ...Array.from({ length: days }, (_, index) => index + 1)]

	const move = (by: number) => {
		if (pickingMonth) return setYear(year + by)
		const next = month + by
		setMonth(next < 1 ? 12 : next > 12 ? 1 : next)
		if (next < 1 || next > 12) setYear(year + by)
	}
	const period = pickingMonth ? 4 : 7
	const current = pickingMonth ? String(year) : key
	const canBack = !min || current > min.slice(0, period)
	const canNext = !max || current < max.slice(0, period)

	return (
		<Sheet title={title} onClose={onClose}>
			<View style={styles.head}>
				<IconButton icon="back" label={pickingMonth ? "Previous year" : "Previous month"} kind="grey" onPress={() => move(-1)} disabled={!canBack} />
				<Pressable accessibilityRole="button" accessibilityHint="Choose another month or year" onPress={() => setPickingMonth(!pickingMonth)} style={styles.month}>
					<Txt v="header">{pickingMonth ? year : `${MONTHS[month - 1]} ${year}`}</Txt>
				</Pressable>
				<IconButton icon="right" label={pickingMonth ? "Next year" : "Next month"} kind="grey" onPress={() => move(1)} disabled={!canNext} />
			</View>
			{pickingMonth ? (
				<View style={styles.grid}>
					{MONTHS.map((name, index) => {
						const date = `${year}-${pad(index + 1)}`
						const off = (!!min && date < min.slice(0, 7)) || (!!max && date > max.slice(0, 7))
						return (
							<Pressable
								key={name}
								accessibilityRole="button"
								accessibilityLabel={`${name} ${year}`}
								accessibilityState={{ disabled: off, selected: date === value.slice(0, 7) }}
								disabled={off}
								onPress={() => {
									setMonth(index + 1)
									setPickingMonth(false)
								}}
								style={[styles.monthCell, date === value.slice(0, 7) && styles.selected]}
							>
								<Txt v="strong" color={date === value.slice(0, 7) ? "#FFFFFF" : off ? colors.inputLine : colors.ink}>
									{name.slice(0, 3)}
								</Txt>
							</Pressable>
						)
					})}
				</View>
			) : (
				<View>
					<View style={styles.grid}>
						{WEEKDAYS.map((day) => (
							<View key={day} style={styles.weekday}>
								<Txt v="caption">{day}</Txt>
							</View>
						))}
						{cells.map((day, index) => {
							if (day === 0) return <View key={"blank" + index} style={styles.cell} />
							const date = `${key}-${pad(day)}`
							const selected = date === value
							const off = !allowed(date)
							return (
								<Pressable key={date} accessibilityRole="button" accessibilityLabel={formatDate(date)} accessibilityState={{ selected, disabled: off }} disabled={off} onPress={() => onPick(date)} style={styles.cell}>
									<View style={[styles.day, date === today && styles.today, selected && styles.selected]}>
										<Txt v={selected || date === today ? "strong" : "body"} maxFontSizeMultiplier={1.2} color={selected ? "#FFFFFF" : off ? "#B4BCCB" : date === today ? colors.accent : colors.ink} style={{ fontSize: 15 }}>
											{day}
										</Txt>
									</View>
								</Pressable>
							)
						})}
					</View>
				</View>
			)}
			<View style={styles.foot}>
				{clearable && value ? <Button small kind="outline" label="Clear" onPress={() => onPick("")} style={{ flex: 1 }} /> : null}
				{allowed(today) ? <Button small kind="soft" label="Today" onPress={() => onPick(today)} style={{ flex: 1 }} /> : null}
			</View>
		</Sheet>
	)
}

const styles = StyleSheet.create({
	head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	month: { minHeight: 44, justifyContent: "center", paddingHorizontal: 16 },
	grid: { flexDirection: "row", flexWrap: "wrap" },
	weekday: { width: `${100 / 7}%`, alignItems: "center", paddingVertical: 6 },
	cell: { width: `${100 / 7}%`, height: 46, alignItems: "center", justifyContent: "center" },
	day: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" },
	today: { backgroundColor: colors.accentSoft },
	selected: { backgroundColor: colors.accent },
	monthCell: { width: "25%", height: 56, borderRadius: 14, alignItems: "center", justifyContent: "center" },
	foot: { flexDirection: "row", gap: 10 },
})
