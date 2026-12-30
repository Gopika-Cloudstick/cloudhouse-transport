import { Image } from "expo-image"
import { useEffect, useRef, useState } from "react"
import type { ComponentRef } from "react"
import { Keyboard, LayoutAnimation, Platform, ScrollView, StatusBar, StyleSheet, TextInput, useWindowDimensions, View } from "react-native"
import { KeyboardAvoidingView, KeyboardEvents } from "react-native-keyboard-controller"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import Svg, { Circle, Defs, RadialGradient, Rect, Stop } from "react-native-svg"

import { getErrorMessage } from "@/core/utils/error"
import { collectErrors, emailError } from "@/core/utils/validation"
import type { FormErrors } from "@/core/utils/validation"
import { useAppSelector } from "@/store/store"
import { colors, fonts } from "@/theme/theme"
import { Button } from "@/ui/controls"
import { PasswordField, TextField } from "@/ui/fields"
import { Icon } from "@/ui/icon"
import type { IconName } from "@/ui/icon"
import { Notice } from "@/ui/layout"
import { Txt } from "@/ui/text"
import { signIn, signInWithSupportCode, signOut } from "./session"

const FEATURES: { icon: IconName; label: string }[] = [
	{ icon: "invoices", label: "Invoices" },
	{ icon: "cash", label: "Payments" },
	{ icon: "receipt", label: "Expenses" },
]

const HEAD_TOP = 24
const HEAD_BOTTOM = 36
const HEAD_TOP_COMPACT = 12
const HEAD_BOTTOM_COMPACT = 16
const SHEET_TOP = 32
const SHEET_BOTTOM = 28
/** Below this window height (landscape, very small phone) the header is always the slim bar. */
const SHORT_WINDOW = 600

type Input = ComponentRef<typeof TextInput>

function Backdrop({ height }: { height: number }) {
	if (height <= 0) return null
	return (
		<Svg style={{ position: "absolute", left: 0, right: 0, top: 0, height }} height={height} pointerEvents="none">
			<Defs>
				<RadialGradient id="violet" cx="85%" cy="8%" rx="70%" ry="45%">
					<Stop offset="0" stopColor={colors.brandViolet} stopOpacity="0.55" />
					<Stop offset="1" stopColor={colors.brandViolet} stopOpacity="0" />
				</RadialGradient>
				<RadialGradient id="magenta" cx="0%" cy="45%" rx="55%" ry="35%">
					<Stop offset="0" stopColor={colors.brandMagenta} stopOpacity="0.35" />
					<Stop offset="1" stopColor={colors.brandMagenta} stopOpacity="0" />
				</RadialGradient>
			</Defs>
			<Rect width="100%" height="100%" fill="url(#violet)" />
			<Rect width="100%" height="100%" fill="url(#magenta)" />
			<Circle cx="88%" cy="10%" r={120} stroke={colors.onInkFaint} strokeWidth={1.5} fill="none" />
			<Circle cx="88%" cy="10%" r={180} stroke={colors.onInkChip} strokeWidth={1.5} fill="none" />
		</Svg>
	)
}

/** True from the moment the keyboard starts to open until it starts to close. */
function useKeyboardOpen(): boolean {
	const [open, setOpen] = useState(false)
	useEffect(() => {
		const change = (next: boolean) => {
			LayoutAnimation.configureNext(LayoutAnimation.create(200, "easeInEaseOut", "opacity"))
			setOpen(next)
		}
		// the library reports the start of the movement; React Native's own events cover a phone where the library is silent
		const subscriptions = [
			KeyboardEvents.addListener("keyboardWillShow", () => change(true)),
			KeyboardEvents.addListener("keyboardWillHide", () => change(false)),
			Keyboard.addListener("keyboardDidShow", () => change(true)),
			Keyboard.addListener("keyboardDidHide", () => change(false)),
		]
		return () => subscriptions.forEach((subscription) => subscription.remove())
	}, [])
	return open
}

/**
 * The brand header on top, then a white sheet that fills the rest of the screen.
 *
 * Keyboard: the header is outside the scroll view, so it can never move under the status bar. While the keyboard is open it
 * shrinks to a slim bar, the page ends at the top of the keyboard and only the form inside the sheet can scroll.
 *
 * `again`: the session ended while the app was open. Signing in as the same user returns to the open form.
 */
export function SignInScreen({ again = false }: { again?: boolean }) {
	const insets = useSafeAreaInsets()
	const window = useWindowDimensions()
	// Expo Go can report a smaller top inset than the status bar really is: never start the header underneath it
	const top = Math.max(insets.top, Platform.OS === "android" ? (StatusBar.currentHeight ?? 0) : 0)
	const user = useAppSelector((state) => state.auth.user)
	const [email, setEmail] = useState(again ? (user?.email ?? "") : "")
	const [password, setPassword] = useState("")
	const [errors, setErrors] = useState<FormErrors<"email" | "password" | "code">>({})
	const [error, setError] = useState("")
	const [busy, setBusy] = useState(false)
	const emailInput = useRef<Input>(null)
	const passwordInput = useRef<Input>(null)

	// With the keyboard closed nothing should need scrolling: if the header with its tagline and chips plus the form do not
	// fit on the screen (small phone, large text, an error shown), the tagline and chips go. Each part is measured on its own,
	// so hiding them does not change the sums and the choice cannot flip back and forth.
	const keyboardOpen = useKeyboardOpen()
	const compact = keyboardOpen || window.height < SHORT_WINDOW
	// tallest page seen at this width: a window that Android shrinks for the keyboard must not change the choice
	const [page, setPage] = useState({ width: 0, height: 0 })
	const [headerHeight, setHeaderHeight] = useState(0)
	const [brandBottom, setBrandBottom] = useState(0)
	const [extrasHeight, setExtrasHeight] = useState(0)
	const [formHeight, setFormHeight] = useState(0)
	const sheetHeight = SHEET_TOP + formHeight + insets.bottom + SHEET_BOTTOM
	const measured = page.height > 0 && brandBottom > 0 && extrasHeight > 0 && formHeight > 0
	const showExtras = !measured || brandBottom + extrasHeight + HEAD_BOTTOM + sheetHeight <= page.height

	// CloudHouse support signs in with a one-time code from the platform console instead of a password
	const [supportMode, setSupportMode] = useState(false)
	const [code, setCode] = useState("")
	const submitCode = async () => {
		if (busy) return
		const cleaned = code.replace(/[\s-]/g, "")
		if (cleaned.length !== 8) {
			setErrors({ code: "Enter the 8-character code from the CloudHouse console" })
			return
		}
		Keyboard.dismiss()
		setBusy(true)
		setError("")
		try {
			await signInWithSupportCode(cleaned)
		} catch (problem) {
			setError(getErrorMessage(problem))
			setBusy(false)
		}
	}

	const submit = async () => {
		if (busy) return
		const found = collectErrors<"email" | "password">({ email: emailError(email, true), password: password === "" ? "Password is required" : "" })
		setErrors(found)
		if (Object.keys(found).length > 0) return
		Keyboard.dismiss()
		setBusy(true)
		setError("")
		try {
			await signIn({ email: email.trim(), password })
		} catch (problem) {
			setError(getErrorMessage(problem))
			setBusy(false)
		}
	}

	const logo = (
		<View style={[styles.logoTile, compact && styles.logoTileSmall]}>
			<Image source={require("../../../assets/logo.png")} style={[styles.logo, compact && styles.logoSmall]} contentFit="contain" accessibilityLabel="Cloudhouse Transport logo" />
		</View>
	)

	return (
		<View
			testID="sign-in-page"
			style={styles.page}
			onLayout={(event) => {
				const { width, height } = event.nativeEvent.layout
				setPage((current) => ({ width, height: current.width === width ? Math.max(current.height, height) : height }))
			}}
		>
			<KeyboardAvoidingView behavior="padding" style={styles.fill}>
				{/* the gradient sits under the header and the sheet's rounded corners */}
				<Backdrop height={headerHeight + 32} />
				<View style={[styles.width, styles.head, compact && styles.headCompact, { paddingTop: top + (compact ? HEAD_TOP_COMPACT : HEAD_TOP) }]} onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}>
					{compact ? (
						<View testID="sign-in-brand-compact" style={styles.brandRow}>
							{logo}
							<Txt accessibilityRole="header" maxFontSizeMultiplier={1.2} numberOfLines={1} color={colors.accentLight} style={styles.nameSmall}>
								Billing, made effortless.
							</Txt>
						</View>
					) : (
						<>
							<View
								testID="sign-in-brand"
								onLayout={(event) => {
									const { y, height } = event.nativeEvent.layout
									setBrandBottom(y + height)
								}}
							>
								{logo}
								<Txt accessibilityRole="header" maxFontSizeMultiplier={1.2} color={colors.accentLight} style={styles.name}>
									{"Billing, made\neffortless."}
								</Txt>
							</View>
							{showExtras ? (
								<View testID="sign-in-extras" onLayout={(event) => setExtrasHeight(event.nativeEvent.layout.height)}>
									<Txt color={colors.onInkMuted} style={styles.tagline}>
										Invoices, payments and expenses for your transport business, in one place.
									</Txt>
									<View style={styles.features}>
										{FEATURES.map((feature) => (
											<View key={feature.label} style={styles.feature}>
												<Icon name={feature.icon} size={14} color={colors.onInkText} />
												<Txt v="caption" color={colors.onInkText}>
													{feature.label}
												</Txt>
											</View>
										))}
									</View>
								</View>
							) : null}
						</>
					)}
				</View>

				<View style={styles.sheet}>
					<ScrollView
						testID="sign-in-scroll"
						contentContainerStyle={[styles.content, { paddingBottom: (keyboardOpen ? 0 : insets.bottom) + SHEET_BOTTOM }]}
						showsVerticalScrollIndicator={false}
						bounces={false}
						overScrollMode="never"
						keyboardShouldPersistTaps="handled"
					>
						<View testID="sign-in-form" style={styles.width} onLayout={(event) => setFormHeight(event.nativeEvent.layout.height)}>
							<Txt v="sheetTitle" style={{ fontSize: 24 }}>
								{again ? "Sign in again" : "Sign in"}
							</Txt>
							<Txt v="muted" style={{ fontSize: 14, marginTop: 6, marginBottom: 24 }}>
								{again ? "Your session has ended. Sign in to continue where you left off." : "Use your work email and password."}
							</Txt>
							{supportMode ? (
								<View style={{ gap: 16 }}>
									<Notice tone="warning" text="For CloudHouse support staff. The session is recorded, shown to the business and ends after 60 minutes at most." />
									<TextField
										label="Support code"
										placeholder="ABCD2345"
										autoCapitalize="characters"
										autoCorrect={false}
										autoComplete="off"
										maxLength={12}
										returnKeyType="go"
										onSubmitEditing={() => void submitCode()}
										value={code}
										error={errors.code}
										onChangeText={(value) => {
											setCode(value)
											setErrors((current) => ({ ...current, code: undefined }))
										}}
									/>
									{error ? <Notice tone="danger" text={error} /> : null}
									<Button label={busy ? "Starting…" : "Start support session"} busy={busy} onPress={() => void submitCode()} />
									<Button
										small
										kind="plain"
										label="Back to normal sign-in"
										disabled={busy}
										onPress={() => {
											setSupportMode(false)
											setError("")
											setErrors({})
										}}
									/>
								</View>
							) : (
								<>
									<View style={{ gap: 16 }}>
										<TextField
											inputRef={emailInput}
											label="Email"
											placeholder="you@company.com"
											keyboardType="email-address"
											autoCapitalize="none"
											autoCorrect={false}
											autoComplete="username"
											textContentType="username"
											returnKeyType="next"
											submitBehavior="submit"
											onSubmitEditing={() => passwordInput.current?.focus()}
											value={email}
											error={errors.email}
											onChangeText={(value) => {
												setEmail(value)
												setErrors((current) => ({ ...current, email: undefined }))
											}}
										/>
										<PasswordField
											inputRef={passwordInput}
											label="Password"
											placeholder="Enter your password"
											autoComplete="current-password"
											textContentType="password"
											returnKeyType="go"
											onSubmitEditing={() => void submit()}
											value={password}
											error={errors.password}
											onChangeText={(value) => {
												setPassword(value)
												setErrors((current) => ({ ...current, password: undefined }))
											}}
										/>
										{error ? <Notice tone="danger" text={error} /> : null}
									</View>
									<View style={{ marginTop: 24 }}>
										<Button label={busy ? "Signing in…" : "Sign in"} busy={busy} onPress={() => void submit()} />
									</View>
									{again ? <Button small kind="plain" label="Sign out and close open forms" disabled={busy} onPress={() => void signOut()} style={{ marginTop: 8 }} /> : null}
									<Txt v="muted" align="center" style={{ marginTop: 18 }}>
										Forgot your password? Ask a colleague to reset it under Settings → Staff.
									</Txt>
									{again ? null : (
										<Button
											small
											kind="plain"
											label="Support sign-in"
											disabled={busy}
											style={{ marginTop: 6 }}
											onPress={() => {
												setSupportMode(true)
												setError("")
												setErrors({})
											}}
										/>
									)}
								</>
							)}
						</View>
					</ScrollView>
				</View>
			</KeyboardAvoidingView>
		</View>
	)
}

const styles = StyleSheet.create({
	page: { flex: 1, backgroundColor: colors.ink },
	fill: { flex: 1 },
	// the form fills the sheet, so there is nothing to scroll when it fits
	content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: SHEET_TOP },
	width: { width: "100%", maxWidth: 520, alignSelf: "center" },
	head: { paddingHorizontal: 24, paddingBottom: HEAD_BOTTOM },
	logoTile: { width: 84, height: 64, borderRadius: 20, backgroundColor: colors.accentLight, alignItems: "center", justifyContent: "center" },
	logo: { width: 64, height: 31 },
	headCompact: { paddingBottom: HEAD_BOTTOM_COMPACT },
	brandRow: { flexDirection: "row", alignItems: "center", gap: 12 },
	logoTileSmall: { width: 48, height: 40, borderRadius: 12 },
	logoSmall: { width: 36, height: 18 },
	nameSmall: { flex: 1, fontFamily: fonts.display, fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
	name: { fontFamily: fonts.display, fontSize: 38, lineHeight: 42, letterSpacing: -0.8, marginTop: 28 },
	tagline: { fontSize: 16, lineHeight: 24, maxWidth: 300, marginTop: 14 },
	features: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 20 },
	feature: { flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.onInkChip },
	sheet: { flex: 1, overflow: "hidden", backgroundColor: colors.card, borderTopLeftRadius: 32, borderTopRightRadius: 32 },
})
