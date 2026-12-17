import { Image } from "expo-image"
import { useEffect, useRef, useState } from "react"
import type { ComponentRef } from "react"
import { Keyboard, Platform, StyleSheet, TextInput, View } from "react-native"
import Svg, { Circle, Defs, RadialGradient, Rect, Stop } from "react-native-svg"
import { KeyboardAwareScrollView } from "react-native-keyboard-controller"
import { useSafeAreaInsets } from "react-native-safe-area-context"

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

function Backdrop() {
	return (
		<Svg style={StyleSheet.absoluteFill} pointerEvents="none">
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

/** `again`: the session ended while the app was open. Signing in as the same user returns to the open form. */
export function SignInScreen({ again = false }: { again?: boolean }) {
	const insets = useSafeAreaInsets()
	const user = useAppSelector((state) => state.auth.user)
	const [email, setEmail] = useState(again ? (user?.email ?? "") : "")
	const [password, setPassword] = useState("")
	const [errors, setErrors] = useState<FormErrors<"email" | "password">>({})
	const [error, setError] = useState("")
	const [busy, setBusy] = useState(false)
	const passwordInput = useRef<ComponentRef<typeof TextInput>>(null)
	const [typing, setTyping] = useState(false)

	// the header stays in place; only its tagline and chips make room while the keyboard is open
	useEffect(() => {
		const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () => setTyping(true))
		const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setTyping(false))
		return () => {
			show.remove()
			hide.remove()
		}
	}, [])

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
			<Backdrop />
			<View style={[styles.width, styles.head, { paddingTop: insets.top + (typing ? 12 : 44) }]}>
				<View style={styles.logoTile}>
					<Image source={require("../../../assets/logo.png")} style={styles.logo} contentFit="contain" accessibilityLabel="Cloudhouse Transport logo" />
				</View>
				<Txt accessibilityRole="header" maxFontSizeMultiplier={1.2} color={colors.accentLight} style={[styles.name, typing && { marginTop: 12 }]}>
					{typing ? "Billing, made effortless." : "Billing, made\neffortless."}
				</Txt>
				{typing ? null : (
					<Txt color={colors.onInkMuted} style={styles.tagline}>
						Invoices, payments and expenses for your transport business, in one place.
					</Txt>
				)}
				<View style={[styles.features, typing && { display: "none" }]}>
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
			<KeyboardAwareScrollView
				showsVerticalScrollIndicator={false}
				showsHorizontalScrollIndicator={false}
				style={styles.scroll}
				bottomOffset={90}
				bounces={false}
				keyboardShouldPersistTaps="handled"
				contentContainerStyle={styles.content}
			>
				<View style={[styles.sheet, { paddingBottom: insets.bottom + 28 }]}>
					<View style={styles.width}>
						<Txt v="sheetTitle" style={{ fontSize: 24 }}>
							{again ? "Sign in again" : "Sign in"}
						</Txt>
						<Txt v="muted" style={{ fontSize: 14, marginTop: 6, marginBottom: 24 }}>
							{again ? "Your session has ended. Sign in to continue where you left off." : "Use your work email and password."}
						</Txt>
						<View style={{ gap: 16 }}>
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
						<Button label={busy ? "Signing in…" : "Sign in"} busy={busy} onPress={() => void submit()} style={{ marginTop: 24 }} />
						{again ? <Button small kind="plain" label="Sign out and close open forms" disabled={busy} onPress={() => void signOut()} style={{ marginTop: 8 }} /> : null}
						<Txt v="muted" align="center" style={{ marginTop: 18 }}>
							Forgot your password? Ask a colleague with admin access to reset it.
						</Txt>
					</View>
				</View>
			</KeyboardAwareScrollView>
		</View>
	)
}

const styles = StyleSheet.create({
	page: { flex: 1, backgroundColor: colors.ink, overflow: "hidden" },
	scroll: { flex: 1 },
	content: { flexGrow: 1 },
	width: { width: "100%", maxWidth: 520, alignSelf: "center" },
	head: { paddingHorizontal: 28, paddingBottom: 36 },
	logoTile: { width: 84, height: 64, borderRadius: 20, backgroundColor: colors.accentLight, alignItems: "center", justifyContent: "center" },
	logo: { width: 64, height: 31 },
	name: { fontFamily: fonts.display, fontSize: 38, lineHeight: 42, letterSpacing: -0.8, marginTop: 28 },
	tagline: { fontSize: 16, lineHeight: 24, maxWidth: 300, marginTop: 14 },
	features: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 20 },
	feature: { flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.onInkChip },
	sheet: { flexGrow: 1, backgroundColor: colors.card, borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingHorizontal: 24, paddingTop: 32 },
})
