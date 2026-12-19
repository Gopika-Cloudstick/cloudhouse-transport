import type { ReactNode } from "react"
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View } from "react-native"
import type { ListRenderItem } from "react-native"
import { KeyboardAwareScrollView } from "react-native-keyboard-controller"
import Animated, { FadeIn, SlideInDown } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { colors, MAX_WIDTH, radius } from "@/theme/theme"
import { IconButton } from "./controls"
import { Icon } from "./icon"
import type { IconName } from "./icon"
import { Overlay } from "./overlay"
import { Txt } from "./text"

interface FrameProps {
	title?: string
	onClose: () => void
	children: ReactNode
	/** While saving: the sheet cannot be dismissed. */
	locked?: boolean
}

/** The white panel that rises from the bottom of the screen. */
export function SheetFrame({ title, onClose, children, locked = false }: FrameProps) {
	const insets = useSafeAreaInsets()
	const { height } = useWindowDimensions()
	const close = () => {
		if (!locked) onClose()
	}
	return (
		<Overlay onBack={close}>
			<Animated.View entering={FadeIn.duration(160)} style={styles.backdrop}>
				<Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} />
			</Animated.View>
			<View style={styles.bottom} pointerEvents="box-none">
				<Animated.View entering={SlideInDown.duration(240)} accessibilityViewIsModal style={[styles.sheet, { maxHeight: height - insets.top - 24, paddingBottom: insets.bottom + 8 }]}>
					<View style={styles.handle} />
					{title ? (
						<View style={styles.head}>
							<Txt v="sheetTitle" style={{ flex: 1 }}>
								{title}
							</Txt>
							<IconButton icon="close" label="Close" kind="grey" onPress={close} disabled={locked} />
						</View>
					) : null}
					{children}
				</Animated.View>
			</View>
		</Overlay>
	)
}

/** A sheet whose content scrolls and moves clear of the keyboard. Children are spaced 14 apart. */
export function Sheet({ children, ...frame }: FrameProps) {
	return (
		<SheetFrame {...frame}>
			<KeyboardAwareScrollView
				showsVerticalScrollIndicator={false}
				showsHorizontalScrollIndicator={false}
				bottomOffset={96}
				keyboardShouldPersistTaps="handled"
				style={styles.scroll}
				contentContainerStyle={styles.content}
			>
				{children}
			</KeyboardAwareScrollView>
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
	backdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.backdrop },
	bottom: { flex: 1, justifyContent: "flex-end", alignItems: "center" },
	sheet: { width: "100%", maxWidth: MAX_WIDTH, backgroundColor: colors.card, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingTop: 10 },
	handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: colors.inputLine, alignSelf: "center" },
	head: { flexDirection: "row", alignItems: "center", paddingLeft: 20, paddingRight: 16, marginTop: 8, gap: 8 },
	scroll: { flexGrow: 0, flexShrink: 1 },
	content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16, gap: 14 },
	listHead: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 4 },
	list: { paddingHorizontal: 20, paddingBottom: 12 },
	action: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 56, paddingVertical: 8 },
	divider: { borderTopWidth: 1, borderTopColor: colors.line },
})
