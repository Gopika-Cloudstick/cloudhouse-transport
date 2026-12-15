import { useEffect, useId, useLayoutEffect, useSyncExternalStore } from "react"
import type { ReactNode } from "react"
import { BackHandler, Keyboard, StyleSheet, View } from "react-native"

// Sheets and dialogs are drawn here, above every screen, instead of in React Native's Modal. The sign-in screen that
// appears when a session ends can then cover an open sheet without closing it, and what was typed is kept.

interface Entry {
	id: string
	node: ReactNode
	onBack: () => void
}

let entries: Entry[] = []
const listeners = new Set<() => void>()

function publish(next: Entry[]) {
	entries = next
	listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}

/** Draws its children above the whole app while it is mounted. The Android back button calls `onBack`. */
export function Overlay({ onBack, children }: { onBack: () => void; children: ReactNode }) {
	const id = useId()
	useLayoutEffect(() => {
		const entry = { id, node: children, onBack }
		publish(entries.some((other) => other.id === id) ? entries.map((other) => (other.id === id ? entry : other)) : [...entries, entry])
	})
	useLayoutEffect(() => {
		Keyboard.dismiss()
		return () => publish(entries.filter((other) => other.id !== id))
	}, [id])
	return null
}

/** `cover` (signing in again) is drawn over everything; `notice` (short messages) over the sheets. */
export function OverlayHost({ children, notice, cover }: { children: ReactNode; notice: ReactNode; cover: ReactNode }) {
	const open = useSyncExternalStore(subscribe, () => entries)
	const covered = Boolean(cover)
	const topId = open.at(-1)?.id

	useEffect(() => {
		if (!topId && !covered) return
		const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
			// while signing in again, back leaves the app instead of closing what is behind
			if (covered) BackHandler.exitApp()
			else entries.at(-1)?.onBack()
			return true
		})
		return () => subscription.remove()
	}, [topId, covered])

	return (
		<View style={styles.fill}>
			<View style={styles.fill} {...hiddenFromReaders(open.length > 0 || covered)}>
				{children}
			</View>
			{open.map((entry) => (
				<View key={entry.id} style={StyleSheet.absoluteFill} {...hiddenFromReaders(covered || entry.id !== topId)}>
					{entry.node}
				</View>
			))}
			{cover ? <View style={StyleSheet.absoluteFill}>{cover}</View> : null}
			{notice}
		</View>
	)
}

function hiddenFromReaders(hidden: boolean) {
	return { accessibilityElementsHidden: hidden, importantForAccessibility: hidden ? ("no-hide-descendants" as const) : ("auto" as const) }
}

const styles = StyleSheet.create({ fill: { flex: 1 } })
