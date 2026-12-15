import { Image } from "expo-image"
import { useRef, useState } from "react"
import type { ComponentRef } from "react"
import { Keyboard, StyleSheet, TextInput, View } from "react-native"
import { KeyboardAwareScrollView } from "react-native-keyboard-controller"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { getErrorMessage } from "@/core/utils/error"
import { collectErrors, emailError } from "@/core/utils/validation"
import type { FormErrors } from "@/core/utils/validation"
import { useAppSelector } from "@/store/store"
import { colors, fonts } from "@/theme/theme"
import { Button } from "@/ui/controls"
import { PasswordField, TextField } from "@/ui/fields"
import { Notice } from "@/ui/layout"
import { Txt } from "@/ui/text"
import { signIn, signOut } from "./session"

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
			<View style={[styles.ring, styles.ringTop]} />
			<View style={[styles.ring, styles.ringLeft]} />
			<KeyboardAwareScrollView bottomOffset={90} bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
				<View style={[styles.width, styles.head, { paddingTop: insets.top + 44 }]}>
					<View style={styles.logoTile}>
						<Image source={require("../../../assets/logo.png")} style={styles.logo} contentFit="contain" accessibilityLabel="Cloudhouse Transport logo" />
					</View>
					<Txt accessibilityRole="header" maxFontSizeMultiplier={1.2} color="#FFFFFF" style={styles.name}>
						{"Cloudhouse\nTransport"}
					</Txt>
					<Txt color={colors.onInkText} style={styles.tagline}>
						Invoices, payments and expenses, wherever the work takes you.
					</Txt>
				</View>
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
	ring: { position: "absolute", borderRadius: 999 },
	ringTop: { top: -90, right: -110, width: 300, height: 300, borderWidth: 44, borderColor: "rgba(42,79,224,0.38)" },
	ringLeft: { top: 250, left: -70, width: 140, height: 140, borderWidth: 24, borderColor: "rgba(143,168,255,0.16)" },
	content: { flexGrow: 1 },
	width: { width: "100%", maxWidth: 520, alignSelf: "center" },
	head: { paddingHorizontal: 28, paddingBottom: 36 },
	logoTile: { width: 64, height: 64, borderRadius: 20, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
	logo: { width: 48, height: 35 },
	name: { fontFamily: fonts.display, fontSize: 34, lineHeight: 38, letterSpacing: -0.7, marginTop: 28 },
	tagline: { fontSize: 16, lineHeight: 24, maxWidth: 290, marginTop: 14 },
	sheet: { flexGrow: 1, backgroundColor: colors.card, borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingHorizontal: 24, paddingTop: 32 },
})
