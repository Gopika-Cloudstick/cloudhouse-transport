import { Image } from "expo-image"
import { useEffect, useRef, useState } from "react"
import type { ComponentRef } from "react"
import { Keyboard, StyleSheet, TextInput, useWindowDimensions, View } from "react-native"
import { KeyboardAwareScrollView, KeyboardEvents } from "react-native-keyboard-controller"
import type { KeyboardAwareScrollViewRef } from "react-native-keyboard-controller"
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
const SHEET_TOP = 32
const SHEET_BOTTOM = 28
/** Space kept between the Sign in button and the keyboard. */
const KEYBOARD_GAP = 16
/** Room kept under the focused field until the form has been measured. */
const FALLBACK_ROOM = 110
/** The page is this much shorter than the window only when Android has shrunk it for the keyboard; the system bars take less. */
const SHRUNK_BY = 120
/** Room for the label above a text box. */
const LABEL_ROOM = 30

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

/**
 * The brand header on top, then a white sheet that fills the rest of the screen. When everything fits, nothing scrolls;
 * on a short screen, with large text or with the keyboard open, the page scrolls so the focused field stays in view.
 *
 * Keyboard: the scroll view keeps `bottomOffset` free between the focused text box and the keyboard. That is set to the
 * distance from the focused box down to the Sign in button, so the button stays above the keyboard as well.
 * On some phones the keyboard library is not running and Android shrinks the page for the keyboard instead, which only
 * brings the text box into view. So once the keyboard is up, the page scrolls to the exact place itself (see `covered`).
 *
 * `again`: the session ended while the app was open. Signing in as the same user returns to the open form.
 */
export function SignInScreen({ again = false }: { again?: boolean }) {
	const insets = useSafeAreaInsets()
	const window = useWindowDimensions()
	const user = useAppSelector((state) => state.auth.user)
	const [email, setEmail] = useState(again ? (user?.email ?? "") : "")
	const [password, setPassword] = useState("")
	const [errors, setErrors] = useState<FormErrors<"email" | "password" | "code">>({})
	const [error, setError] = useState("")
	const [busy, setBusy] = useState(false)
	const emailInput = useRef<Input>(null)
	const passwordInput = useRef<Input>(null)
	const [headerHeight, setHeaderHeight] = useState(0)

	// The page must not scroll when the keyboard is closed. Heights from onLayout: if the header with its tagline and
	// chips plus the form do not fit on the screen (small phone, large text, an error shown), the tagline and chips go.
	// Each part is measured on its own, so hiding them does not change the sums and the choice cannot flip back and forth.
	const [viewport, setViewport] = useState(0)
	const [brandBottom, setBrandBottom] = useState(0)
	const [extrasHeight, setExtrasHeight] = useState(0)
	const [formHeight, setFormHeight] = useState(0)
	const sheetHeight = SHEET_TOP + formHeight + insets.bottom + SHEET_BOTTOM
	const measured = viewport > 0 && brandBottom > 0 && extrasHeight > 0 && formHeight > 0
	const showExtras = !measured || brandBottom + extrasHeight + HEAD_BOTTOM + sheetHeight <= viewport

	// bottoms of the focused text box and of the Sign in button, both inside the form column
	const column = useRef<ComponentRef<typeof View>>(null)
	const focused = useRef<"email" | "password">("email")
	const [inputBottom, setInputBottom] = useState(0)
	const [inputHeight, setInputHeight] = useState(0)
	const [buttonBottom, setButtonBottom] = useState(0)
	const measureFocused = () => {
		const input = focused.current === "email" ? emailInput.current : passwordInput.current
		if (!input || !column.current) return
		input.measureLayout(column.current, (_x, y, _width, height) => {
			setInputBottom(y + height)
			setInputHeight(height)
		})
	}
	const focus = (which: "email" | "password") => {
		focused.current = which
		measureFocused()
	}
	// no more than 30% of the screen: on a small phone the focused field must not be pushed up out of view
	const keepBelow = inputBottom > 0 && buttonBottom > 0 ? Math.min(Math.max(KEYBOARD_GAP, buttonBottom - inputBottom + KEYBOARD_GAP), window.height * 0.3) : FALLBACK_ROOM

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

	const scroll = useRef<KeyboardAwareScrollViewRef>(null)
	const [pageHeight, setPageHeight] = useState(0)
	/** Where the open keyboard starts on the screen; null while it is closed. */
	const [keyboardTop, setKeyboardTop] = useState<number | null>(null)
	useEffect(() => {
		// the library's events, not React Native's: those come when the keyboard starts to open, and the library scrolls after them
		const shown = KeyboardEvents.addListener("keyboardDidShow", (event) => setKeyboardTop(Keyboard.metrics()?.screenY ?? window.height - event.height))
		const hidden = KeyboardEvents.addListener("keyboardDidHide", () => setKeyboardTop(null))
		return () => {
			shown.remove()
			hidden.remove()
		}
	}, [window.height])
	const covered = keyboardTop !== null || (pageHeight > 0 && window.height - pageHeight > SHRUNK_BY)
	const visibleHeight = keyboardTop === null ? pageHeight : Math.min(pageHeight, keyboardTop)
	// far enough to show the button, but never so far that the focused box and its label leave the top
	const formTop = headerHeight + SHEET_TOP
	const showButton = formTop + (buttonBottom > 0 ? buttonBottom + KEYBOARD_GAP : inputBottom + FALLBACK_ROOM) - visibleHeight
	const scrollTarget = Math.min(showButton, formTop + inputBottom - inputHeight - LABEL_ROOM - insets.top)
	// the measured places are those of the password form; the support code form has its own fields
	useEffect(() => {
		if (!supportMode && covered && inputBottom > 0) scroll.current?.scrollTo({ y: Math.max(0, scrollTarget), animated: true })
	}, [supportMode, covered, inputBottom, scrollTarget])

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

	return (
		<View style={styles.page}>
			<KeyboardAwareScrollView
				ref={scroll}
				testID="sign-in-scroll"
				style={styles.scroll}
				contentContainerStyle={styles.content}
				bottomOffset={keepBelow}
				showsVerticalScrollIndicator={false}
				bounces={false}
				overScrollMode="never"
				keyboardShouldPersistTaps="handled"
				// tallest seen: should the window ever shrink for the keyboard, the header must not change while typing
				onLayout={(event) => {
					const height = event.nativeEvent.layout.height
					setViewport((current) => Math.max(current, height))
					setPageHeight(height)
				}}
			>
				{/* the gradient sits under the header and the sheet's rounded corners, and scrolls with them */}
				<Backdrop height={headerHeight + 32} />
				<View style={[styles.width, styles.head, { paddingTop: insets.top + HEAD_TOP }]} onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}>
					<View
						testID="sign-in-brand"
						onLayout={(event) => {
							const { y, height } = event.nativeEvent.layout
							setBrandBottom(y + height)
						}}
					>
						<View style={styles.logoTile}>
							<Image source={require("../../../assets/logo.png")} style={styles.logo} contentFit="contain" accessibilityLabel="Cloudhouse Transport logo" />
						</View>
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
				</View>

				<View style={[styles.sheet, { paddingBottom: insets.bottom + SHEET_BOTTOM }]}>
					<View ref={column} testID="sign-in-form" collapsable={false} style={styles.width} onLayout={(event) => setFormHeight(event.nativeEvent.layout.height)}>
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
										onFocus={() => focus("email")}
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
										onFocus={() => focus("password")}
										value={password}
										error={errors.password}
										onChangeText={(value) => {
											setPassword(value)
											setErrors((current) => ({ ...current, password: undefined }))
										}}
									/>
									{error ? <Notice tone="danger" text={error} /> : null}
								</View>
								<View
									style={{ marginTop: 24 }}
									onLayout={(event) => {
										setButtonBottom(event.nativeEvent.layout.y + event.nativeEvent.layout.height)
										// an error message above moved the button, and maybe the focused box: measure that again
										measureFocused()
									}}
								>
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
				</View>
			</KeyboardAwareScrollView>
		</View>
	)
}

const styles = StyleSheet.create({
	page: { flex: 1, backgroundColor: colors.ink },
	scroll: { flex: 1 },
	// exactly the screen's height when the form fits, so the white sheet reaches the bottom and there is nothing to scroll
	content: { flexGrow: 1 },
	width: { width: "100%", maxWidth: 520, alignSelf: "center" },
	head: { paddingHorizontal: 24, paddingBottom: HEAD_BOTTOM },
	logoTile: { width: 84, height: 64, borderRadius: 20, backgroundColor: colors.accentLight, alignItems: "center", justifyContent: "center" },
	logo: { width: 64, height: 31 },
	name: { fontFamily: fonts.display, fontSize: 38, lineHeight: 42, letterSpacing: -0.8, marginTop: 28 },
	tagline: { fontSize: 16, lineHeight: 24, maxWidth: 300, marginTop: 14 },
	features: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 20 },
	feature: { flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.onInkChip },
	sheet: { flexGrow: 1, backgroundColor: colors.card, borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingHorizontal: 24, paddingTop: SHEET_TOP },
})
