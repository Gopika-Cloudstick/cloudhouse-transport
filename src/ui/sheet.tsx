import { useEffect, useRef } from "react"
import type { ComponentRef, ReactNode } from "react"
import { FlatList, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from "react-native"
import type { LayoutChangeEvent, ListRenderItem, NativeScrollEvent, NativeSyntheticEvent } from "react-native"
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller"
import Animated, { Extrapolation, interpolate, useAnimatedStyle, useSharedValue } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { colors, MAX_WIDTH, radius } from "@/theme/theme"
import { IconButton } from "./controls"
import { Icon } from "./icon"
import type { IconName } from "./icon"
import { Overlay, useOverlayProgress } from "./overlay"
import { Txt } from "./text"

interface FrameProps {
	title?: string
	onClose: () => void
	children: ReactNode
	/** While saving: the sheet cannot be dismissed. */
	locked?: boolean
}

/**
 * The white panel that rises from the bottom of the screen. While the keyboard is open the whole panel sits on top of
 * it, shrinking if it has to, so nothing in the sheet (its buttons included) is ever hidden behind the keyboard.
 */
export function SheetFrame({ title, onClose, children, locked = false }: FrameProps) {
	const close = () => {
		if (!locked) onClose()
	}
	return (
		<Overlay onBack={close}>
			<SheetPanel title={title} onClose={close} locked={locked}>
				{children}
			</SheetPanel>
		</Overlay>
	)
}

/**
 * Rendered inside the overlay host, so its animations keep running while the sheet slides away after its owner has
 * closed it. The sheet slides by its own measured height, so it starts and ends just off the bottom edge.
 */
function SheetPanel({ title, onClose, children, locked }: FrameProps) {
	const insets = useSafeAreaInsets()
	const { height: screenHeight } = useWindowDimensions()
	const keyboard = useReanimatedKeyboardAnimation()
	const progress = useOverlayProgress()
	const measured = useSharedValue(0)
	// keyboard.height is negative while the keyboard is open
	const lift = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, -keyboard.height.value) }))
	// the safe-area gap below the sheet is only needed while it sits on the screen edge, not on the keyboard
	const edge = useAnimatedStyle(() => ({ paddingBottom: interpolate(keyboard.progress.value, [0, 1], [insets.bottom + 8, 8], Extrapolation.CLAMP) }))
	// until the sheet has been measured it is pushed a whole screen down, so it can never show for a frame in place
	const slide = useAnimatedStyle(() => {
		const distance = measured.value > 0 ? measured.value + Math.max(0, -keyboard.height.value) : screenHeight
		return { transform: [{ translateY: (1 - progress.value) * distance }] }
	})
	return (
		<Animated.View style={[styles.bottom, { paddingTop: insets.top + 24 }, lift]} pointerEvents="box-none">
			<Animated.View
				accessibilityViewIsModal
				onLayout={(event) => {
					measured.value = event.nativeEvent.layout.height
				}}
				style={[styles.sheet, edge, slide]}
			>
				<View style={styles.handle} />
				{title ? (
					<View style={styles.head}>
						<Txt v="sheetTitle" style={{ flex: 1 }}>
							{title}
						</Txt>
						<IconButton icon="close" label="Close" kind="grey" onPress={onClose} disabled={locked} />
					</View>
				) : null}
				{children}
			</Animated.View>
		</Animated.View>
	)
}

/**
 * Once the keyboard has opened and the sheet has shrunk to fit above it, scrolls the field being typed in back into view.
 * Moving between fields after that is handled by the ScrollView itself.
 */
function useKeepFocusedInView() {
	const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
	const offset = useRef(0)
	const viewport = useRef(0)
	useEffect(() => {
		const subscription = Keyboard.addListener("keyboardDidShow", () => {
			requestAnimationFrame(() => {
				const input = TextInput.State.currentlyFocusedInput()
				const view = scroll.current
				const content = view?.getInnerViewRef()
				if (!input || !view || !content) return
				// fails quietly when the field belongs to another sheet
				input.measureLayout(
					content,
					(_x, y, _width, height) => {
						const top = y - 16
						const bottom = y + height + 16
						if (bottom > offset.current + viewport.current) view.scrollTo({ y: bottom - viewport.current, animated: true })
						else if (top < offset.current) view.scrollTo({ y: Math.max(0, top), animated: true })
					},
					() => undefined,
				)
			})
		})
		return () => subscription.remove()
	}, [])
	return {
		ref: scroll,
		onLayout: (event: LayoutChangeEvent) => {
			viewport.current = event.nativeEvent.layout.height
		},
		onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
			offset.current = event.nativeEvent.contentOffset.y
		},
	}
}

interface SheetProps extends FrameProps {
	/** The sheet's buttons. They stay fixed below the scrolling content, so they are always in reach, keyboard open or not. */
	footer?: ReactNode
}

/** A sheet whose content scrolls and stays clear of the keyboard. Children are spaced 14 apart. */
export function Sheet({ children, footer, ...frame }: SheetProps) {
	const focus = useKeepFocusedInView()
	return (
		<SheetFrame {...frame}>
			<ScrollView
				{...focus}
				showsVerticalScrollIndicator={false}
				showsHorizontalScrollIndicator={false}
				scrollEventThrottle={16}
				keyboardShouldPersistTaps="handled"
				style={styles.scroll}
				contentContainerStyle={[styles.content, footer ? styles.contentAboveFooter : null]}
			>
				{children}
			</ScrollView>
			{footer ? <View style={styles.footer}>{footer}</View> : null}
		</SheetFrame>
	)
}

interface ListSheetProps<T> {
	title: string
	onClose: () => void
	data: T[]
	renderItem: ListRenderItem<T>
	keyOf: (item: T) => string
	header?: ReactNode
	empty: string
}

export function ListSheet<T>({ title, onClose, data, renderItem, keyOf, header, empty }: ListSheetProps<T>) {
	return (
		<SheetFrame title={title} onClose={onClose}>
			{header ? <View style={styles.listHead}>{header}</View> : null}
			<FlatList
				showsVerticalScrollIndicator={false}
				showsHorizontalScrollIndicator={false}
				data={data}
				keyExtractor={keyOf}
				renderItem={renderItem}
				keyboardShouldPersistTaps="handled"
				keyboardDismissMode="on-drag"
				style={styles.scroll}
				contentContainerStyle={styles.list}
				ListEmptyComponent={
					<Txt v="muted" align="center" style={{ paddingVertical: 28 }}>
						{empty}
					</Txt>
				}
			/>
		</SheetFrame>
	)
}

export interface Action {
	label: string
	icon: IconName
	onPress: () => void
	danger?: boolean
	note?: string
}

/** Things to do with one record. The sheet closes first, so an action can open another sheet or screen. */
export function ActionSheet({ title, actions, onClose }: { title: string; actions: (Action | false | null | undefined)[]; onClose: () => void }) {
	const shown = actions.filter((action) => !!action)
	return (
		<Sheet title={title} onClose={onClose}>
			<View>
				{shown.map((action, index) => (
					<Pressable
						key={action.label}
						accessibilityRole="button"
						onPress={() => {
							onClose()
							action.onPress()
						}}
						style={({ pressed }) => [styles.action, index > 0 && styles.divider, pressed && { backgroundColor: colors.inputBg }]}
					>
						<Icon name={action.icon} color={action.danger ? colors.danger : colors.ink} />
						<View style={{ flex: 1 }}>
							<Txt v="strong" color={action.danger ? colors.danger : colors.ink} style={{ fontSize: 15 }}>
								{action.label}
							</Txt>
							{action.note ? <Txt v="caption">{action.note}</Txt> : null}
						</View>
					</Pressable>
				))}
			</View>
		</Sheet>
	)
}

const styles = StyleSheet.create({
	bottom: { flex: 1, justifyContent: "flex-end", alignItems: "center" },
	// flexShrink lets the sheet give up height (its scroll area shrinks) when the keyboard leaves less room
	sheet: { width: "100%", maxWidth: MAX_WIDTH, flexShrink: 1, backgroundColor: colors.card, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingTop: 10 },
	handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: colors.inputLine, alignSelf: "center" },
	// same 20 side padding as the content, so the close button lines up with the right edge of the fields and cards below
	head: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, marginTop: 8, gap: 8 },
	scroll: { flexGrow: 0, flexShrink: 1 },
	content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16, gap: 14 },
	contentAboveFooter: { paddingBottom: 4 },
	footer: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4, borderTopWidth: 1, borderTopColor: colors.line },
	listHead: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 4 },
	list: { paddingHorizontal: 20, paddingBottom: 12 },
	action: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 56, paddingVertical: 8 },
	divider: { borderTopWidth: 1, borderTopColor: colors.line },
})
