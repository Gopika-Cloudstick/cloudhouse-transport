import { createContext, useContext, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react"
import type { ReactElement, ReactNode } from "react"
import { BackHandler, Keyboard, Pressable, StyleSheet, View } from "react-native"
import Animated, { Easing, makeMutable, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated"
import type { SharedValue } from "react-native-reanimated"

import { colors } from "@/theme/theme"

// Sheets and dialogs are drawn here, above every screen, instead of in React Native's Modal. The sign-in screen that
// appears when a session ends can then cover an open sheet without closing it, and what was typed is kept.
//
// The host owns every overlay's animation. When the component that opened an overlay unmounts it, the overlay is not
// removed at once: it stays on screen, untouchable, while it animates out, and only then goes. One backdrop is shared by
// all overlays and sits just below the topmost open one, so going from one sheet straight to another (an action sheet
// opening the form it offers) keeps the screen dimmed instead of flashing.

export const OPEN_MS = 280
export const CLOSE_MS = 220
const OPEN_EASING = Easing.bezier(0.2, 0.8, 0.2, 1)
const CLOSE_EASING = Easing.bezier(0.4, 0, 1, 1)

interface Entry {
	id: string
	node: ReactNode
	onBack: () => void
	/** Its owner has unmounted it: it is animating out and is removed when that ends. */
	closing: boolean
}

let entries: Entry[] = []
let nextId = 0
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

function getEntries() {
	return entries
}

function upsert(entry: Entry) {
	publish(entries.some((other) => other.id === entry.id) ? entries.map((other) => (other.id === entry.id ? entry : other)) : [...entries, entry])
}

function startClosing(id: string) {
	publish(entries.map((other) => (other.id === id ? { ...other, closing: true } : other)))
}

function removeClosed(id: string) {
	if (entries.some((other) => other.id === id && other.closing)) publish(entries.filter((other) => other.id !== id))
}

/** 0 while hidden, 1 once fully shown. Content drawn in an overlay animates itself from this. */
const ProgressContext = createContext<SharedValue<number>>(makeMutable(1))

export function useOverlayProgress() {
	return useContext(ProgressContext)
}

/**
 * Draws its children above the whole app while it is mounted, animating in on mount and out on unmount. The Android
 * back button and a tap on the backdrop call `onBack`. Hooks that animate with `useOverlayProgress` must live in a
 * component inside `children`, since only those render within the host.
 */
export function Overlay({ onBack, children }: { onBack: () => void; children: ReactNode }) {
	const [id] = useState(() => `overlay-${++nextId}`)
	useLayoutEffect(() => {
		upsert({ id, node: children, onBack, closing: false })
	})
	useLayoutEffect(() => {
		Keyboard.dismiss()
		return () => {
			Keyboard.dismiss()
			startClosing(id)
		}
	}, [id])
	return null
}

/** `cover` (signing in again) is drawn over everything; `notice` (short messages) over the sheets. */
export function OverlayHost({ children, notice, cover }: { children: ReactNode; notice: ReactNode; cover: ReactNode }) {
	const all = useSyncExternalStore(subscribe, getEntries, getEntries)
	const covered = Boolean(cover)
	const top = all.findLast((entry) => !entry.closing)
	const topId = top?.id
	const dimmed = useSharedValue(0)

	useEffect(() => {
		dimmed.value = withTiming(topId ? 1 : 0, topId ? { duration: OPEN_MS, easing: OPEN_EASING } : { duration: CLOSE_MS, easing: CLOSE_EASING })
	}, [topId, dimmed])

	useEffect(() => {
		if (!topId && !covered) return
		const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
			// while signing in again, back leaves the app instead of closing what is behind
			if (covered) BackHandler.exitApp()
			else entries.findLast((entry) => !entry.closing)?.onBack()
			return true
		})
		return () => subscription.remove()
	}, [topId, covered])

	// One keyed list, so React moves the backdrop between overlays instead of remounting it.
	const backdrop = <Backdrop key="backdrop" dimmed={dimmed} active={Boolean(topId)} onPress={() => entries.findLast((entry) => !entry.closing)?.onBack()} />
	const anchor = topId ?? all.at(-1)?.id
	const layers: ReactElement[] = []
	for (const entry of all) {
		if (entry.id === anchor) layers.push(backdrop)
		layers.push(<EntryLayer key={entry.id} entry={entry} hidden={covered || entry.id !== topId} />)
	}
	if (!anchor) layers.push(backdrop)

	return (
		<View style={styles.fill}>
			{/* collapsable={false}: hiding the app from screen readers would otherwise turn this from a flattened view into a real one,
			    and moving the whole app into it rebuilds every screen, which blinks each time a sheet opens or closes */}
			<View testID="app-content" collapsable={false} style={styles.fill} {...hiddenFromReaders(Boolean(topId) || covered)}>
				{children}
			</View>
			{layers}
			{cover ? <View style={StyleSheet.absoluteFill}>{cover}</View> : null}
			{notice}
		</View>
	)
}

function Backdrop({ dimmed, active, onPress }: { dimmed: SharedValue<number>; active: boolean; onPress: () => void }) {
	const fade = useAnimatedStyle(() => ({ opacity: dimmed.value }))
	return (
		<Animated.View style={[styles.backdrop, fade]} pointerEvents={active ? "auto" : "none"} {...hiddenFromReaders(true)}>
			<Pressable style={StyleSheet.absoluteFill} onPress={onPress} accessible={false} />
		</Animated.View>
	)
}

function EntryLayer({ entry, hidden }: { entry: Entry; hidden: boolean }) {
	const progress = useSharedValue(0)
	const { id, closing } = entry
	useEffect(() => {
		if (!closing) {
			progress.value = withTiming(1, { duration: OPEN_MS, easing: OPEN_EASING })
			return
		}
		progress.value = withTiming(0, { duration: CLOSE_MS, easing: CLOSE_EASING })
		const timer = setTimeout(() => removeClosed(id), CLOSE_MS + 20)
		return () => clearTimeout(timer)
	}, [closing, id, progress])
	// the host itself is going (the app's root remounting): drop what was only waiting to finish closing
	useEffect(() => () => removeClosed(id), [id])
	return (
		<View style={StyleSheet.absoluteFill} pointerEvents={closing ? "none" : "box-none"} {...hiddenFromReaders(hidden)}>
			<ProgressContext.Provider value={progress}>{entry.node}</ProgressContext.Provider>
		</View>
	)
}

function hiddenFromReaders(hidden: boolean) {
	return { accessibilityElementsHidden: hidden, importantForAccessibility: hidden ? ("no-hide-descendants" as const) : ("auto" as const) }
}

const styles = StyleSheet.create({
	fill: { flex: 1 },
	backdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.backdrop },
})
