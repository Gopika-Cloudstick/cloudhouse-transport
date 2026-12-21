import { Image } from "expo-image"
import { useEffect, useRef, useState } from "react"
import type { ComponentRef } from "react"
import { Animated, Keyboard, ScrollView, StyleSheet, TextInput, View } from "react-native"
import { KeyboardEvents } from "react-native-keyboard-controller"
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
import { signIn, signOut } from "./session"

const FEATURES: { icon: IconName; label: string }[] = [
	{ icon: "invoices", label: "Invoices" },
	{ icon: "cash", label: "Payments" },
	{ icon: "receipt", label: "Expenses" },
]

/** Rounded top edge of the white sheet. It sticks under the short header while the form scrolls. */
const CAP = 32
/** Header height below the status bar once it has shrunk: the small logo. */
const COLLAPSED = 72
const HEAD_TOP = 24
const LOGO_W = 84
const LOGO_H = 64
const LOGO_SCALE = 0.75
/** Space kept between the Sign in button and the keyboard. */
const GAP = 16

type Box = ComponentRef<typeof View>

function Backdrop({ height, top = 0 }: { height: number; top?: number }) {
	if (height <= 0) return null
	return (
		<Svg style={{ position: "absolute", left: 0, right: 0, top, height }} height={height} pointerEvents="none">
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
 * Layout, top to bottom:
 * - the brand header, fixed on the page behind everything;
 * - a scroll view that starts below the short header. Its content is a transparent gap as tall as the rest of the open header,
 *   the sheet's rounded edge (a sticky header of the scroll view), then the white form.
 * Scrolling up slides the white sheet over the header, which shrinks to the small logo; once the edge reaches the short header
 * it sticks there and the form scrolls under it. The sheet and its edge are one scrolling piece, so they can never come apart,
 * and the header animations run on the native driver, frame for frame with the scroll.
 *
 * Keyboard: once it is open, the page scrolls so the focused field and the Sign in button are both above it.
 *
 * `again`: the session ended while the app was open. Signing in as the same user returns to the open form.
 */
export function SignInScreen({ again = false }: { again?: boolean }) {
	const insets = useSafeAreaInsets()
	const user = useAppSelector((state) => state.auth.user)
	const [email, setEmail] = useState(again ? (user?.email ?? "") : "")
	const [password, setPassword] = useState("")
	const [errors, setErrors] = useState<FormErrors<"email" | "password">>({})
	const [error, setError] = useState("")
	const [busy, setBusy] = useState(false)
	const passwordInput = useRef<ComponentRef<typeof TextInput>>(null)

	const collapsed = insets.top + COLLAPSED
	const [pageHeight, setPageHeight] = useState(0)
	const [headerHeight, setHeaderHeight] = useState(0)
	const [viewport, setViewport] = useState(0)
	const [keyboard, setKeyboard] = useState(0)
	// tallest the scroll view has been: if the window shrinks for the keyboard, the keyboard covers that much less
	const [fullViewport, setFullViewport] = useState(0)
	const overlap = Math.max(0, keyboard - Math.max(0, fullViewport - viewport))
	const range = Math.max(1, headerHeight - collapsed)

	const [scrollY] = useState(() => new Animated.Value(0))
	const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null)
	const body = useRef<Box>(null)
	const emailBox = useRef<Box>(null)
	const passwordBox = useRef<Box>(null)
	const buttonBox = useRef<Box>(null)
	// read by fit(), which runs from keyboard and focus callbacks
	const live = useRef({ offset: 0, bodyTop: 0, focused: 0, keyboard: 0, visible: 0 })
	useEffect(() => {
		live.current.keyboard = keyboard
		live.current.visible = viewport - overlap
	}, [keyboard, viewport, overlap])

	/** Scrolls so the focused field and the Sign in button are both between the sheet's edge and the keyboard. */
	const fit = () => {
		const state = live.current
		const field = state.focused === 1 ? emailBox.current : state.focused === 2 ? passwordBox.current : null
		if (!field || !buttonBox.current || !body.current || state.keyboard <= 0) return
		const parent = body.current
		buttonBox.current.measureLayout(parent, (_bx, buttonY, _bw, buttonH) => {
			field.measureLayout(parent, (_fx, fieldY) => {
				const showButton = state.bodyTop + buttonY + buttonH + GAP - state.visible
				const keepField = state.bodyTop + fieldY - CAP - 8
				const target = Math.max(0, Math.min(Math.max(state.offset, Math.min(showButton, keepField)), keepField))
				if (Math.abs(target - state.offset) > 1) scrollRef.current?.scrollTo({ y: target, animated: true })
			})
		})
	}
	// after the next layout pass, so the room made for the keyboard exists before scrolling into it
	const fitSoon = () => setTimeout(fit, 60)

	useEffect(() => {
		const subscriptions = [
			// start scrolling as the keyboard starts to rise; keyboardDidShow checks the final position again
			KeyboardEvents.addListener("keyboardWillShow", (event) => {
				setKeyboard(event.height)
				live.current.keyboard = event.height
				fitSoon()
			}),
			KeyboardEvents.addListener("keyboardDidShow", (event) => {
				setKeyboard(event.height)
				fitSoon()
			}),
			KeyboardEvents.addListener("keyboardDidHide", () => setKeyboard(0)),
		]
		return () => subscriptions.forEach((subscription) => subscription?.remove())
		// fitSoon reads refs only
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [])

	const focus = (which: number) => {
		live.current.focused = which
		if (live.current.keyboard > 0) fitSoon()
	}

	// the scroll position drives the header animations on the native side; the listener keeps a copy for fit().
	// The listener runs on scroll events, never during render.
	// eslint-disable-next-line react-hooks/refs
	const [onScroll] = useState(() =>
		Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
			useNativeDriver: true,
			listener: (event: { nativeEvent: { contentOffset: { y: number } } }) => {
				live.current.offset = event.nativeEvent.contentOffset.y
			},
		}),
	)

	const clamp = { extrapolate: "clamp" } as const
	const logoMotion = {
		transform: [
			{ translateX: scrollY.interpolate({ inputRange: [0, range], outputRange: [0, (-LOGO_W * (1 - LOGO_SCALE)) / 2], ...clamp }) },
			{ translateY: scrollY.interpolate({ inputRange: [0, range], outputRange: [0, -(HEAD_TOP + LOGO_H / 2 - (12 + (LOGO_H * LOGO_SCALE) / 2))], ...clamp }) },
			{ scale: scrollY.interpolate({ inputRange: [0, range], outputRange: [1, LOGO_SCALE], ...clamp }) },
		],
	}
	// rises at 0.6x the sheet's speed, so the sheet gains on it by 0.4x the scroll: with 36 of space under the chips it
	// reaches them after 90 of scroll. Gone by 80, whatever the header's height (large text makes the header taller).
	const fadeEnd = Math.max(1, Math.min(range * 0.3, 80))
	const introMotion = {
		opacity: scrollY.interpolate({ inputRange: [0, fadeEnd], outputRange: [1, 0], ...clamp }),
		transform: [{ translateY: scrollY.interpolate({ inputRange: [0, range], outputRange: [0, -range * 0.6], ...clamp }) }],
	}
	const shortTitleMotion = { opacity: scrollY.interpolate({ inputRange: [range * 0.6, range], outputRange: [0, 1], ...clamp }) }
	// once the edge sticks, the form scrolls behind its rounded corners: fill them with the header's colours
	const cornersMotion = { opacity: scrollY.interpolate({ inputRange: [range - 1, range], outputRange: [0, 1], ...clamp }) }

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
		<View style={styles.page} onLayout={(event) => setPageHeight(event.nativeEvent.layout.height)}>
			<Backdrop height={pageHeight} />

			{/* the header, behind the scroll view: the sheet slides over its lower part */}
			<View pointerEvents="none" style={styles.header}>
				<View style={[styles.width, styles.head, { paddingTop: insets.top + HEAD_TOP }]} onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}>
					<Animated.View style={[styles.logoTile, logoMotion]}>
						<Image source={require("../../../assets/logo.png")} style={styles.logo} contentFit="contain" accessibilityLabel="Cloudhouse Transport logo" />
					</Animated.View>
					<Animated.View style={introMotion}>
						<Txt accessibilityRole="header" maxFontSizeMultiplier={1.2} color={colors.accentLight} style={styles.name}>
							{"Billing, made\neffortless."}
						</Txt>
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
					</Animated.View>
					<Animated.View style={[styles.shortTitle, { top: insets.top + 12, left: 24 + LOGO_W * LOGO_SCALE + 12 }, shortTitleMotion]}>
						<Txt maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} color={colors.accentLight} style={styles.shortTitleText}>
							Billing, made effortless.
						</Txt>
					</Animated.View>
				</View>
			</View>

			<Animated.ScrollView
				ref={scrollRef}
				style={[styles.scroll, { top: collapsed }]}
				onLayout={(event) => {
					const height = event.nativeEvent.layout.height
					setViewport(height)
					setFullViewport((current) => Math.max(current, height))
				}}
				onScroll={onScroll}
				scrollEventThrottle={16}
				stickyHeaderIndices={[1]}
				showsVerticalScrollIndicator={false}
				bounces={false}
				overScrollMode="never"
				keyboardShouldPersistTaps="handled"
			>
				{/* see-through: the open header shows here */}
				<View style={{ height: Math.max(0, headerHeight - collapsed) }} />
				<View style={styles.cap}>
					<Animated.View style={[styles.corners, cornersMotion]}>
						<Backdrop height={pageHeight} top={-collapsed} />
					</Animated.View>
					<View style={styles.capFace} />
				</View>
				<View
					ref={body}
					style={[styles.body, { minHeight: Math.max(0, viewport - CAP), paddingBottom: insets.bottom + 28 + overlap }]}
					onLayout={(event) => {
						live.current.bodyTop = event.nativeEvent.layout.y
						if (live.current.keyboard > 0) fitSoon()
					}}
				>
					<View style={styles.width}>
						<Txt v="sheetTitle" style={{ fontSize: 24 }}>
							{again ? "Sign in again" : "Sign in"}
						</Txt>
						<Txt v="muted" style={{ fontSize: 14, marginTop: 6, marginBottom: 24 }}>
							{again ? "Your session has ended. Sign in to continue where you left off." : "Use your work email and password."}
						</Txt>
						<View style={{ gap: 16 }}>
							<View ref={emailBox} collapsable={false}>
								<TextField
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
									onFocus={() => focus(1)}
									value={email}
									error={errors.email}
									onChangeText={(value) => {
										setEmail(value)
										setErrors((current) => ({ ...current, email: undefined }))
									}}
								/>
							</View>
							<View ref={passwordBox} collapsable={false}>
								<PasswordField
									inputRef={passwordInput}
									label="Password"
									placeholder="Enter your password"
									autoComplete="current-password"
									textContentType="password"
									returnKeyType="go"
									onSubmitEditing={() => void submit()}
									onFocus={() => focus(2)}
									value={password}
									error={errors.password}
									onChangeText={(value) => {
										setPassword(value)
										setErrors((current) => ({ ...current, password: undefined }))
									}}
								/>
							</View>
							{error ? <Notice tone="danger" text={error} /> : null}
						</View>
						<View ref={buttonBox} collapsable={false} style={{ marginTop: 24 }}>
							<Button label={busy ? "Signing in…" : "Sign in"} busy={busy} onPress={() => void submit()} />
						</View>
						{again ? <Button small kind="plain" label="Sign out and close open forms" disabled={busy} onPress={() => void signOut()} style={{ marginTop: 8 }} /> : null}
						<Txt v="muted" align="center" style={{ marginTop: 18 }}>
							Forgot your password? Ask a colleague with admin access to reset it.
						</Txt>
					</View>
				</View>
			</Animated.ScrollView>
		</View>
	)
}

const styles = StyleSheet.create({
	page: { flex: 1, backgroundColor: colors.ink, overflow: "hidden" },
	header: { position: "absolute", top: 0, left: 0, right: 0 },
	scroll: { position: "absolute", left: 0, right: 0, bottom: 0 },
	width: { width: "100%", maxWidth: 520, alignSelf: "center" },
	head: { paddingHorizontal: 24, paddingBottom: 36 },
	logoTile: { width: LOGO_W, height: LOGO_H, borderRadius: 20, backgroundColor: colors.accentLight, alignItems: "center", justifyContent: "center" },
	logo: { width: 64, height: 31 },
	name: { fontFamily: fonts.display, fontSize: 38, lineHeight: 42, letterSpacing: -0.8, marginTop: 28 },
	tagline: { fontSize: 16, lineHeight: 24, maxWidth: 300, marginTop: 14 },
	features: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 20 },
	feature: { flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.onInkChip },
	shortTitle: { position: "absolute", right: 24, height: LOGO_H * LOGO_SCALE, justifyContent: "center" },
	shortTitleText: { fontFamily: fonts.display, fontSize: 18 },
	cap: { height: CAP },
	corners: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, overflow: "hidden", backgroundColor: colors.ink },
	capFace: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.card, borderTopLeftRadius: 32, borderTopRightRadius: 32 },
	body: { backgroundColor: colors.card, paddingHorizontal: 24 },
})
