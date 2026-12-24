import { useRef } from "react"
import type { ComponentRef, ReactNode } from "react"
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from "react-native"
// the gesture-handler ScrollView, so a sideways drag on the chips scrolls them instead of swiping the page behind
import { ScrollView } from "react-native-gesture-handler"
import type { StyleProp, ViewStyle } from "react-native"

import { colors, fonts, radius, SCREEN_PADDING, tones } from "@/theme/theme"
import type { Tone } from "@/theme/theme"
import { useAccent } from "@/theme/brand"
import type { Accent } from "@/theme/brand"
import { Icon } from "./icon"
import type { IconName } from "./icon"
import { Txt } from "./text"

type ButtonKind = "primary" | "outline" | "danger" | "dangerOutline" | "soft" | "plain"

// The accent buttons take the business's brand colour when it has one (see theme/brand.ts).
const buttons = (a: Accent): Record<ButtonKind, { bg: string; pressed: string; fg: string; border?: string }> => ({
	primary: { bg: a.accent, pressed: a.accentPressed, fg: a.onAccent },
	outline: { bg: colors.card, pressed: colors.track, fg: colors.ink, border: colors.inputLine },
	danger: { bg: colors.danger, pressed: colors.dangerPressed, fg: "#FFFFFF" },
	dangerOutline: { bg: colors.card, pressed: colors.dangerSoft, fg: colors.danger, border: colors.dangerBorder },
	soft: { bg: a.accentSoft, pressed: a.accentSoftPressed, fg: a.accent },
	plain: { bg: "transparent", pressed: colors.track, fg: a.accent },
})

interface ButtonProps {
	label: string
	onPress: () => void
	kind?: ButtonKind
	icon?: IconName
	busy?: boolean
	disabled?: boolean
	/** 44 high instead of 56 */
	small?: boolean
	style?: StyleProp<ViewStyle>
	accessibilityLabel?: string
}

export function Button({ label, onPress, kind = "primary", icon, busy = false, disabled = false, small = false, style, accessibilityLabel }: ButtonProps) {
	const look = buttons(useAccent())[kind]
	const off = disabled || busy
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={accessibilityLabel ?? label}
			accessibilityState={{ disabled: off, busy }}
			disabled={off}
			onPress={onPress}
			style={({ pressed }) => [
				styles.button,
				small && styles.buttonSmall,
				{ backgroundColor: pressed ? look.pressed : look.bg, opacity: disabled && !busy ? 0.5 : 1 },
				look.border ? { borderWidth: 1, borderColor: look.border } : null,
				style,
			]}
		>
			{busy ? <ActivityIndicator color={look.fg} size="small" /> : icon ? <Icon name={icon} size={18} color={look.fg} /> : null}
			<Txt v="strong" color={look.fg} numberOfLines={1} style={{ fontSize: small ? 14 : 16, flexShrink: 1 }}>
				{label}
			</Txt>
		</Pressable>
	)
}

interface IconButtonProps {
	icon: IconName
	label: string
	onPress: () => void
	kind?: "circle" | "add" | "square" | "plain" | "grey" | "tall"
	disabled?: boolean
	color?: string
	/** A dot that shows something is switched on, such as a filter. */
	marked?: boolean
}

export function IconButton({ icon, label, onPress, kind = "circle", disabled = false, color, marked = false }: IconButtonProps) {
	const accent = useAccent()
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityState={{ disabled }}
			disabled={disabled}
			onPress={onPress}
			hitSlop={2}
			style={({ pressed }) => [styles.icon, styles[kind], kind === "add" && { backgroundColor: accent.accent }, { opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}
		>
			<Icon name={icon} size={kind === "add" ? 22 : 20} strokeWidth={kind === "add" ? 2.2 : 2} color={color ?? (kind === "add" ? accent.onAccent : colors.ink)} />
			{marked ? <View style={[styles.dot, { backgroundColor: accent.accent }]} /> : null}
		</Pressable>
	)
}

export function Pill({ label, tone, large = false, dot = false }: { label: string; tone: Tone; large?: boolean; dot?: boolean }) {
	if (dot) {
		return (
			<View style={styles.statusDot}>
				<View style={[styles.statusMark, { backgroundColor: tones[tone].fg }]} />
				<Txt v="tiny" color={tones[tone].fg} style={{ fontFamily: fonts.semibold, fontSize: 12 }}>
					{label}
				</Txt>
			</View>
		)
	}
	return (
		<View style={[styles.pill, large && styles.pillLarge, { backgroundColor: tones[tone].bg }]}>
			<Txt v="tiny" color={tones[tone].fg} style={{ fontFamily: fonts.semibold, fontSize: large ? 12 : 11 }}>
				{label}
			</Txt>
		</View>
	)
}

interface ChoiceProps<T extends string> {
	options: readonly { value: T; label: string }[]
	value: T
	onChange: (value: T) => void
	/** Read aloud by screen readers. */
	label: string
	disabled?: boolean
}

/** One row of filter chips that scrolls sideways to the edges of the screen. */
export function Chips<T extends string>({ options, value, onChange, label }: ChoiceProps<T>) {
	const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
	const accent = useAccent()
	const activeChip = accent.branded ? { backgroundColor: accent.accent, borderColor: accent.accent } : styles.chipActive
	return (
		<ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.chipsRow} contentContainerStyle={styles.chips}>
			{options.map((option) => {
				const active = option.value === value
				return (
					<Pressable
						key={option.value}
						accessibilityRole="radio"
						accessibilityState={{ checked: active }}
						onPress={() => onChange(option.value)}
						onLayout={active ? (event) => scroll.current?.scrollTo({ x: Math.max(0, event.nativeEvent.layout.x - 80), animated: false }) : undefined}
						hitSlop={{ top: 4, bottom: 4 }}
						style={[styles.chip, active && activeChip]}
					>
						<Txt v="label" color={active ? accent.onAccent : colors.chipText}>
							{option.label}
						</Txt>
					</Pressable>
				)
			})}
		</ScrollView>
	)
}

/** Choices that wrap over several lines, as used for the payment mode. */
export function ChoiceChips<T extends string>({ options, value, onChange, label, disabled }: ChoiceProps<T>) {
	const accent = useAccent()
	return (
		<View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.choices}>
			{options.map((option) => {
				const active = option.value === value
				return (
					<Pressable key={option.value} disabled={disabled} accessibilityRole="radio" accessibilityState={{ checked: active, disabled }} onPress={() => onChange(option.value)} style={[styles.choice, active && { backgroundColor: accent.accentSoft, borderColor: accent.accent }]}>
						<Txt v="strong" color={active ? accent.accent : colors.textLabel}>
							{option.label}
						</Txt>
					</Pressable>
				)
			})}
		</View>
	)
}

/** Choices as a two-column grid of tiles with an icon, as used for the payment mode. */
export function TileChoices<T extends string>({ options, value, onChange, label, disabled, icons }: ChoiceProps<T> & { icons: Record<T, IconName> }) {
	const accent = useAccent()
	const activeTile = accent.branded ? { borderWidth: 1.5, borderColor: accent.accent, backgroundColor: accent.accentSoft } : styles.tileActive
	return (
		<View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.tiles}>
			{options.map((option) => {
				const active = option.value === value
				return (
					<Pressable key={option.value} disabled={disabled} accessibilityRole="radio" accessibilityState={{ checked: active, disabled }} onPress={() => onChange(option.value)} style={[styles.tile, active && activeTile]}>
						<Icon name={icons[option.value]} size={20} strokeWidth={1.8} color={colors.ink} />
						<Txt v="label" numberOfLines={1} style={{ flexShrink: 1 }}>
							{option.label}
						</Txt>
					</Pressable>
				)
			})}
		</View>
	)
}

export function Segmented<T extends string>({ options, value, onChange, label, disabled }: ChoiceProps<T>) {
	const accent = useAccent()
	const activeSegment = accent.branded ? { backgroundColor: accent.accent } : styles.segmentActive
	return (
		<View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.segmented}>
			{options.map((option) => {
				const active = option.value === value
				return (
					<Pressable key={option.value} disabled={disabled} accessibilityRole="radio" accessibilityState={{ checked: active, disabled }} onPress={() => onChange(option.value)} style={[styles.segment, active && activeSegment]}>
						<Txt v="strong" color={active ? accent.onAccent : colors.textMuted} numberOfLines={1}>
							{option.label}
						</Txt>
					</Pressable>
				)
			})}
		</View>
	)
}

export function SwitchRow({ label, note, value, onChange, disabled }: { label: string; note?: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
	const accent = useAccent()
	return (
		<Pressable accessibilityRole="switch" accessibilityLabel={note ? `${label}. ${note}` : label} accessibilityState={{ checked: value, disabled }} disabled={disabled} onPress={() => onChange(!value)} style={styles.switchRow}>
			<View style={{ flex: 1 }}>
				<Txt v="strong">{label}</Txt>
				{note ? (
					<Txt v="caption" style={{ marginTop: 2 }}>
						{note}
					</Txt>
				) : null}
			</View>
			<View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
				<Switch value={value} disabled={disabled} trackColor={{ false: colors.switchOff, true: accent.accent }} thumbColor="#FFFFFF" ios_backgroundColor={colors.switchOff} />
			</View>
		</Pressable>
	)
}

/** "Al Noor Auto Garage" -> "AN" */
export function initials(name: string): string {
	const words = name.trim().split(/\s+/).filter(Boolean)
	const first = [...(words[0] ?? "")]
	const letters = words.length > 1 ? first[0] + [...words[1]][0] : first.slice(0, 2).join("")
	return letters.toUpperCase() || "?"
}

export function Avatar({ name, dark = false }: { name: string; dark?: boolean }) {
	return (
		<View style={[styles.avatar, dark && styles.avatarDark]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
			<Txt v="label" color={dark ? "#FFFFFF" : colors.ink} numberOfLines={1} style={[styles.avatarText, { fontSize: dark ? 14 : 13, lineHeight: dark ? 18 : 17 }]} maxFontSizeMultiplier={1}>
				{initials(name)}
			</Txt>
		</View>
	)
}

export function IconTile({ icon, tone, size = 40, round = false }: { icon: IconName; tone: Tone; size?: number; round?: boolean }) {
	return (
		<View style={{ width: size, height: size, borderRadius: round ? size / 2 : size * 0.3, backgroundColor: tones[tone].bg, alignItems: "center", justifyContent: "center" }}>
			<Icon name={icon} size={size > 34 ? 20 : 18} color={tones[tone].fg} />
		</View>
	)
}

export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
	const accent = useAccent()
	return (
		<Pressable accessibilityRole="button" onPress={onPress} hitSlop={12} style={({ pressed }) => ({ paddingVertical: 8, opacity: pressed ? 0.6 : 1 })}>
			<Txt v="label" color={accent.accent}>
				{label}
			</Txt>
		</Pressable>
	)
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
	return <View style={[styles.row, style]}>{children}</View>
}

const styles = StyleSheet.create({
	button: { minHeight: 56, borderRadius: radius.button, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
	buttonSmall: { minHeight: 44, borderRadius: 12, paddingHorizontal: 14 },
	icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
	circle: { borderRadius: 22, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
	grey: { borderRadius: 22, backgroundColor: colors.ground },
	add: { width: 44, height: 44, borderRadius: radius.button, backgroundColor: colors.accent },
	square: { width: 48, height: 48, borderRadius: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
	plain: {},
	tall: { width: 56, height: 56, borderRadius: radius.button, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.inputLine },
	dot: { position: "absolute", top: 10, right: 10, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
	statusDot: { flexDirection: "row", alignItems: "center", gap: 5 },
	statusMark: { width: 6, height: 6, borderRadius: 3 },
	pill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, alignSelf: "flex-start" },
	pillLarge: { paddingHorizontal: 12, paddingVertical: 4 },
	chipsRow: { marginHorizontal: -SCREEN_PADDING, flexGrow: 0 },
	chips: { paddingHorizontal: SCREEN_PADDING, gap: 8 },
	chip: { minHeight: 36, paddingHorizontal: 16, borderRadius: radius.chip, borderWidth: 1, borderColor: colors.inputLine, backgroundColor: colors.card, justifyContent: "center" },
	chipActive: { backgroundColor: colors.ink, borderColor: colors.ink },
	tiles: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
	tile: { flexBasis: "47%", flexGrow: 1, minHeight: 52, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, borderRadius: radius.input, borderWidth: 1, borderColor: colors.inputLine, backgroundColor: colors.card },
	tileActive: { borderWidth: 1.5, borderColor: colors.ink, backgroundColor: colors.accentSoft },
	choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
	choice: { minHeight: 44, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.inputLine, backgroundColor: colors.card, justifyContent: "center" },
	choiceActive: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
	segmented: { flexDirection: "row", gap: 6, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, padding: 6 },
	segment: { flex: 1, minHeight: 44, borderRadius: 15, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
	segmentActive: { backgroundColor: colors.ink },
	switchRow: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.ground, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, minHeight: 56 },
	avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.ground, alignItems: "center", justifyContent: "center" },
	avatarDark: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.ink },
	// Explicit line height and no font padding so the initials sit at the true centre of the circle on Android.
	avatarText: { fontFamily: fonts.bold, letterSpacing: 0.8, textAlign: "center", textAlignVertical: "center", includeFontPadding: false },
	row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
})
