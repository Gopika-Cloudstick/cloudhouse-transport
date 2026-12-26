import { useState } from "react"
import type { ComponentRef, ReactNode, Ref } from "react"
import { Pressable, StyleSheet, TextInput, View } from "react-native"
import type { TextInputProps } from "react-native"

import { formatDate } from "@/core/utils/format"
import { sanitizePhone } from "@/core/utils/validation"
import { colors, fonts, radius } from "@/theme/theme"
import { useAccent } from "@/theme/brand"
import { CalendarSheet } from "./calendar"
import { IconButton } from "./controls"
import { Icon } from "./icon"
import { ListSheet } from "./sheet"
import { Txt } from "./text"

interface FieldProps {
	label: string
	error?: string
	hint?: string
	optional?: boolean
	children?: ReactNode
}

/** Label above, control, then the error or a hint. */
export function Field({ label, error, hint, optional, children }: FieldProps) {
	return (
		<View>
			<Txt v="label" style={styles.label}>
				{label}
				{optional ? <Txt v="caption"> (optional)</Txt> : null}
			</Txt>
			{children}
			{error ? (
				<Txt v="error" style={styles.below} accessibilityLiveRegion="polite">
					{error}
				</Txt>
			) : hint ? (
				<Txt v="caption" style={styles.below}>
					{hint}
				</Txt>
			) : null}
		</View>
	)
}

interface TextFieldProps extends Omit<TextInputProps, "style" | "onChange"> {
	label: string
	error?: string
	hint?: string
	optional?: boolean
	inputRef?: Ref<ComponentRef<typeof TextInput>>
	right?: ReactNode
	/** Large amount in the display font, as on the payment sheet. */
	large?: boolean
}

export function TextField({ label, error, hint, optional, inputRef, right, large, multiline, editable = true, onFocus, onBlur, ...input }: TextFieldProps) {
	const accent = useAccent()
	const [focused, setFocused] = useState(false)
	return (
		<Field label={label} error={error} hint={hint} optional={optional}>
			<View style={[styles.box, large && styles.boxLarge, multiline && styles.boxMulti, focused && styles.boxFocused, focused && accent.branded && { borderColor: accent.accent, boxShadow: `0 0 0 1px ${accent.accent}` }, !!error && styles.boxError, !editable && styles.boxOff]}>
				<TextInput
					ref={inputRef}
					accessibilityLabel={label}
					placeholderTextColor={colors.placeholder}
					maxFontSizeMultiplier={1.4}
					multiline={multiline}
					editable={editable}
					returnKeyType={multiline ? undefined : "done"}
					onFocus={(event) => {
						setFocused(true)
						onFocus?.(event)
					}}
					onBlur={(event) => {
						setFocused(false)
						onBlur?.(event)
					}}
					{...input}
					style={[styles.input, large && styles.inputLarge, multiline && styles.inputMulti, !editable && { color: colors.textMuted }]}
				/>
				{right}
			</View>
		</Field>
	)
}

export function PasswordField({ visibleAtStart = false, ...props }: TextFieldProps & { visibleAtStart?: boolean }) {
	const [visible, setVisible] = useState(visibleAtStart)
	return (
		<TextField
			autoCapitalize="none"
			autoCorrect={false}
			spellCheck={false}
			{...props}
			secureTextEntry={!visible}
			right={<IconButton kind="plain" icon={visible ? "eyeOff" : "eye"} color={colors.textMuted} label={visible ? "Hide password" : "Show password"} onPress={() => setVisible(!visible)} />}
		/>
	)
}

export function PhoneField({ onChangeText, ...props }: TextFieldProps) {
	return <TextField keyboardType="phone-pad" autoComplete="tel" {...props} onChangeText={(value) => onChangeText?.(sanitizePhone(value))} />
}

/** Keeps digits and one decimal point, so a comma keyboard works too. The sign is handled by `signed`. */
export function cleanNumber(value: string): string {
	const negative = value.trim().startsWith("-")
	// "1,234.50" pasted: commas are thousands; "12,5" typed: the comma is the decimal point
	const dotted = value.includes(".") ? value.replace(/,/g, "") : value.replace(",", ".")
	const digits = dotted.replace(/[^\d.]/g, "")
	const [whole, ...rest] = digits.split(".")
	return (negative ? "-" : "") + whole + (rest.length > 0 ? "." + rest.join("") : "")
}

interface NumberFieldProps extends Omit<TextFieldProps, "onChangeText"> {
	value: string
	onChangeText: (value: string) => void
	/** Number keyboards have no minus key, so a button switches the sign. */
	signed?: boolean
	whole?: boolean
}

export function NumberField({ value, onChangeText, signed = false, whole = false, right, ...props }: NumberFieldProps) {
	const negative = value.startsWith("-")
	const change = (text: string) => {
		const next = cleanNumber(text)
		const unsigned = whole ? next.replace(/\D/g, "") : next.replace("-", "")
		onChangeText((signed && (text.trim().startsWith("-") || negative) ? "-" : "") + unsigned)
	}
	return (
		<TextField
			keyboardType={whole ? "number-pad" : "decimal-pad"}
			{...props}
			value={value}
			onChangeText={change}
			right={
				signed ? (
					<Pressable accessibilityRole="button" accessibilityLabel={negative ? "Make the amount positive" : "Make the amount negative"} onPress={() => onChangeText(negative ? value.slice(1) : "-" + value)} style={styles.sign}>
						<Txt v="strong" color={negative ? colors.danger : colors.textMuted}>
							+/−
						</Txt>
					</Pressable>
				) : (
					right
				)
			}
		/>
	)
}

interface PressFieldProps extends FieldProps {
	text: string
	placeholder: string
	icon: "down" | "calendar"
	onPress: () => void
	disabled?: boolean
}

function PressField({ text, placeholder, icon, onPress, disabled, ...field }: PressFieldProps) {
	return (
		<Field {...field}>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={`${field.label}, ${text || placeholder}`}
				accessibilityState={{ disabled }}
				disabled={disabled}
				onPress={onPress}
				style={({ pressed }) => [styles.box, styles.press, !!field.error && styles.boxError, disabled && styles.boxOff, pressed && { backgroundColor: colors.track }]}
			>
				<Txt numberOfLines={1} color={text ? (disabled ? colors.textMuted : colors.ink) : colors.placeholder} style={{ flex: 1, fontSize: 15 }}>
					{text || placeholder}
				</Txt>
				<Icon name={icon} size={icon === "down" ? 16 : 18} strokeWidth={2} color={colors.textMuted} />
			</Pressable>
		</Field>
	)
}

interface DateFieldProps extends Omit<FieldProps, "children"> {
	/** YYYY-MM-DD, or "" */
	value: string
	onChange: (value: string) => void
	min?: string
	max?: string
	/** Adds a Clear button. */
	clearable?: boolean
	placeholder?: string
	disabled?: boolean
}

export function DateField({ value, onChange, min, max, clearable, placeholder = "Choose a date", disabled, ...field }: DateFieldProps) {
	const [open, setOpen] = useState(false)
	return (
		<>
			<PressField {...field} text={value ? formatDate(value) : ""} placeholder={placeholder} icon="calendar" onPress={() => setOpen(true)} disabled={disabled} />
			{open ? (
				<CalendarSheet
					title={field.label}
					value={value}
					min={min}
					max={max}
					clearable={clearable}
					onClose={() => setOpen(false)}
					onPick={(next) => {
						setOpen(false)
						onChange(next)
					}}
				/>
			) : null}
		</>
	)
}

export interface SelectOption {
	value: string
	label: string
	note?: string
	/** Also found by the search, without being shown. */
	keywords?: string
}

interface SelectFieldProps extends Omit<FieldProps, "children"> {
	value: string
	options: SelectOption[]
	onChange: (value: string) => void
	placeholder?: string
	searchable?: boolean
	disabled?: boolean
	empty?: string
	/** Shown under the list's title, for example "Add a bank". */
	action?: ReactNode
}

export function SelectField({ value, options, onChange, placeholder = "Choose", searchable, disabled, empty, action, ...field }: SelectFieldProps) {
	const [open, setOpen] = useState(false)
	return (
		<>
			<PressField {...field} text={options.find((option) => option.value === value)?.label ?? ""} placeholder={placeholder} icon="down" onPress={() => setOpen(true)} disabled={disabled} />
			{open ? (
				<SelectSheet
					title={field.label}
					value={value}
					options={options}
					searchable={searchable}
					empty={empty}
					action={action}
					onClose={() => setOpen(false)}
					onPick={(next) => {
						setOpen(false)
						onChange(next)
					}}
				/>
			) : null}
		</>
	)
}

interface SelectSheetProps {
	title: string
	value: string
	options: SelectOption[]
	searchable?: boolean
	empty?: string
	action?: ReactNode
	onClose: () => void
	onPick: (value: string) => void
}

export function SelectSheet({ title, value, options, searchable = options.length > 8, empty = "Nothing to choose from", action, onClose, onPick }: SelectSheetProps) {
	const [search, setSearch] = useState("")
	const accent = useAccent()
	const words = search.trim().toLowerCase()
	const shown = words ? options.filter((option) => `${option.label} ${option.note ?? ""} ${option.keywords ?? ""}`.toLowerCase().includes(words)) : options
	return (
		<ListSheet
			title={title}
			onClose={onClose}
			data={shown}
			keyOf={(option) => option.value}
			empty={words ? "No matches" : empty}
			header={
				searchable || action ? (
					<View style={{ gap: 10 }}>
						{searchable ? <SearchBox value={search} onChange={setSearch} placeholder="Search" /> : null}
						{action}
					</View>
				) : undefined
			}
			renderItem={({ item }) => {
				const active = item.value === value
				return (
					<Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => onPick(item.value)} style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.inputBg }]}>
						<View style={{ flex: 1 }}>
							<Txt v={active ? "strong" : "body"} color={active ? accent.accent : colors.ink} style={{ fontSize: 15 }}>
								{item.label}
							</Txt>
							{item.note ? <Txt v="caption">{item.note}</Txt> : null}
						</View>
						{active ? <Icon name="check" size={18} color={accent.accent} /> : null}
					</Pressable>
				)
			}}
		/>
	)
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
	return (
		<View style={styles.search}>
			<Icon name="search" size={18} strokeWidth={2} color={colors.textMuted} />
			<TextInput
				accessibilityLabel={placeholder}
				value={value}
				onChangeText={onChange}
				placeholder={placeholder}
				placeholderTextColor={colors.placeholder}
				maxFontSizeMultiplier={1.4}
				autoCorrect={false}
				autoCapitalize="none"
				returnKeyType="search"
				style={styles.searchInput}
			/>
			{value ? <IconButton kind="plain" icon="close" color={colors.textMuted} label="Clear search" onPress={() => onChange("")} /> : null}
		</View>
	)
}

const styles = StyleSheet.create({
	label: { marginBottom: 6 },
	below: { marginTop: 6 },
	box: { flexDirection: "row", alignItems: "center", minHeight: 52, borderWidth: 1, borderColor: colors.inputLine, borderRadius: radius.input, backgroundColor: colors.inputBg, paddingRight: 4 },
	boxLarge: { minHeight: 56, backgroundColor: colors.card },
	boxMulti: { alignItems: "flex-start" },
	boxFocused: { borderColor: colors.accent, backgroundColor: colors.card, boxShadow: `0 0 0 1px ${colors.accent}` },
	boxError: { borderColor: colors.danger },
	boxOff: { backgroundColor: colors.ground, borderColor: colors.line },
	input: { flex: 1, minHeight: 50, paddingVertical: 0, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 16, color: colors.ink },
	inputLarge: { fontFamily: fonts.display, fontSize: 22 },
	inputMulti: { minHeight: 92, paddingVertical: 14, textAlignVertical: "top" },
	press: { paddingLeft: 16, paddingRight: 14, gap: 8 },
	sign: { minWidth: 44, height: 44, alignItems: "center", justifyContent: "center" },
	option: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
	search: { flexDirection: "row", alignItems: "center", height: 48, borderWidth: 1, borderColor: colors.line, borderRadius: radius.input, backgroundColor: colors.card, paddingLeft: 16, paddingRight: 2 },
	searchInput: { flex: 1, height: 46, paddingVertical: 0, paddingHorizontal: 10, fontFamily: fonts.regular, fontSize: 14, color: colors.ink },
})
