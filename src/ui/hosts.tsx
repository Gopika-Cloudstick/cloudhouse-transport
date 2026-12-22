import { useEffect, useRef, useState } from "react"
import { AccessibilityInfo, Pressable, StyleSheet, View } from "react-native"
import Animated, { FadeIn, FadeOut, useAnimatedStyle } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { registerConfirmHandler } from "@/core/utils/confirm"
import type { ConfirmRequest } from "@/core/utils/confirm"
import { subscribeToast } from "@/core/utils/toast"
import type { ToastMessage } from "@/core/utils/toast"
import { colors } from "@/theme/theme"
import { Button } from "./controls"
import { Icon } from "./icon"
import { Overlay, useOverlayProgress } from "./overlay"
import { Txt } from "./text"

export function ConfirmHost() {
	const [requests, setRequests] = useState<ConfirmRequest[]>([])
	useEffect(() => registerConfirmHandler((request) => setRequests((list) => [...list, request])), [])
	const request = requests[0]
	if (!request) return null
	const answer = (confirmed: boolean) => {
		setRequests((list) => list.filter((other) => other.id !== request.id))
		request.resolve(confirmed)
	}
	return (
		<Overlay key={request.id} onBack={() => answer(false)}>
			<ConfirmDialog request={request} answer={answer} />
		</Overlay>
	)
}

/** Rendered inside the overlay host, so it can fade out after it has been answered. */
function ConfirmDialog({ request, answer }: { request: ConfirmRequest; answer: (confirmed: boolean) => void }) {
	const progress = useOverlayProgress()
	const appear = useAnimatedStyle(() => ({
		opacity: progress.value,
		transform: [{ translateY: (1 - progress.value) * 16 }, { scale: 0.96 + progress.value * 0.04 }],
	}))
	return (
		<View style={styles.center} pointerEvents="box-none">
			<Animated.View style={[styles.dialog, appear]} accessibilityViewIsModal>
				<Txt v="sheetTitle">{request.title ?? "Please confirm"}</Txt>
				<Txt color={colors.textMuted} style={{ marginTop: 8 }}>
					{request.message}
				</Txt>
				<View style={styles.buttons}>
					<Button label={request.cancelLabel ?? "Cancel"} kind="outline" onPress={() => answer(false)} style={styles.half} />
					<Button label={request.confirmLabel ?? "Confirm"} kind={request.danger ? "danger" : "primary"} onPress={() => answer(true)} style={styles.half} />
				</View>
			</Animated.View>
		</View>
	)
}

export function ToastHost() {
	const insets = useSafeAreaInsets()
	const [toast, setToast] = useState<ToastMessage | null>(null)
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
	useEffect(
		() =>
			subscribeToast((message) => {
				setToast(message)
				AccessibilityInfo.announceForAccessibility(message.text)
				clearTimeout(timer.current)
				timer.current = setTimeout(() => setToast(null), message.kind === "error" ? 6000 : 3500)
			}),
		[],
	)
	if (!toast) return null
	const bad = toast.kind === "error"
	return (
		<View style={[styles.toastArea, { top: insets.top + 10 }]} pointerEvents="box-none">
			<Animated.View key={toast.id} entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)}>
				<Pressable onPress={() => setToast(null)} accessibilityRole="alert" style={styles.toast}>
					<Icon name={bad ? "alert" : "check"} size={18} color={bad ? colors.onInkBad : colors.onInkGood} />
					<Txt v="strong" color="#FFFFFF" style={{ flexShrink: 1, lineHeight: 20 }}>
						{toast.text}
					</Txt>
				</Pressable>
			</Animated.View>
		</View>
	)
}

const styles = StyleSheet.create({
	center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
	dialog: { width: "100%", maxWidth: 420, backgroundColor: colors.card, borderRadius: 24, padding: 22 },
	buttons: { flexDirection: "row", gap: 10, marginTop: 22 },
	half: { flex: 1, minHeight: 50, paddingHorizontal: 8 },
	toastArea: { position: "absolute", left: 20, right: 20, alignItems: "center" },
	toast: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.ink, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 13, boxShadow: "0 8px 24px rgba(11,18,32,0.28)" },
})
