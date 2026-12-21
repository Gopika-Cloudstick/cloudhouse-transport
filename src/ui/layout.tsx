import { router } from "expo-router"
import { useEffect, useMemo, useState } from "react"
import type { ReactElement, ReactNode } from "react"
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native"
import type { StyleProp, ViewStyle } from "react-native"
import { KeyboardAwareScrollView, KeyboardStickyView } from "react-native-keyboard-controller"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { getErrorMessage, httpStatus } from "@/core/utils/error"
import { useOnline } from "@/hooks/use-online"
import { colors, MAX_WIDTH, radius, SCREEN_PADDING, TAB_HEADER_HEIGHT, TOP_FADE_HEIGHT } from "@/theme/theme"
import { Button, IconButton, TextLink } from "./controls"
import { TopFade } from "./gradient"
import { ScrollContext, useScrollReport, useTabPage } from "./tab-page"
import { Icon } from "./icon"
import type { IconName } from "./icon"
import { Txt } from "./text"

export function Card({ children, style, hero = false, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; hero?: boolean; padded?: boolean }) {
	return <View style={[styles.card, hero && styles.cardHero, !padded && { paddingVertical: 0 }, style]}>{children}</View>
}

export function PressCard({ children, onPress, label, style }: { children: ReactNode; onPress: () => void; label: string; style?: StyleProp<ViewStyle> }) {
	return (
		<Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.inputBg }, style]}>
			{children}
		</Pressable>
	)
}

/** A row inside a card with `padded={false}`; every row but the first has a line above it. */
export function ListRow({ children, first, onPress, label }: { children: ReactNode; first: boolean; onPress?: () => void; label?: string }) {
	const style = [styles.listRow, !first && styles.divider]
	if (!onPress) return <View style={style}>{children}</View>
	return (
		<Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [...style, pressed && { opacity: 0.6 }]}>
			{children}
		</Pressable>
	)
}

export function SectionHeader({ title, action, onAction, right }: { title: string; action?: string; onAction?: () => void; right?: ReactNode }) {
	return (
		<View style={styles.sectionHeader}>
			<Txt v="section" style={{ flex: 1 }}>
				{title}
			</Txt>
			{action && onAction ? <TextLink label={action} onPress={onAction} /> : right}
		</View>
	)
}

/** Label on the left, value on the right. */
export function DetailRow({ label, value, strong = false, color }: { label: string; value: string; strong?: boolean; color?: string }) {
	return (
		<View style={styles.detailRow}>
			<Txt v="muted" style={{ flexShrink: 0, maxWidth: "48%", lineHeight: 20 }}>
				{label}
			</Txt>
			<Txt v={strong ? "amountS" : "body"} color={color} align="right" selectable style={{ flex: 1, fontSize: 13.5, lineHeight: 20 }}>
				{value}
			</Txt>
		</View>
	)
}

export function Progress({ percent, dark = false }: { percent: number; dark?: boolean }) {
	const width = Math.max(0, Math.min(100, percent))
	return (
		<View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: width }} style={[styles.track, { backgroundColor: dark ? colors.onInkFaint : colors.line }]}>
			<View style={{ width: `${width}%`, height: 6, borderRadius: 3, backgroundColor: dark ? colors.accentLight : colors.accent }} />
		</View>
	)
}

export function Notice({ text, tone = "warning", icon = "alert", children }: { text: string; tone?: "warning" | "danger" | "neutral" | "accent" | "success"; icon?: IconName; children?: ReactNode }) {
	const look = {
		warning: [colors.warning, colors.warningSoft],
		danger: [colors.danger, colors.dangerSoft],
		neutral: [colors.neutral, colors.neutralSoft],
		accent: [colors.accent, colors.accentSoft],
		success: [colors.success, colors.successSoft],
	}[tone]
	return (
		<View accessibilityRole="alert" style={[styles.notice, { backgroundColor: look[1] }]}>
			<Icon name={icon} size={18} color={look[0]} />
			<View style={{ flex: 1, gap: 10 }}>
				<Txt v="muted" color={look[0]}>
					{text}
				</Txt>
				{children}
			</View>
		</View>
	)
}

interface QueryState {
	isPending: boolean
	isError: boolean
	error: unknown
	data: unknown
	dataUpdatedAt: number
	refetch: () => Promise<unknown>
}

const clock = (time: number) => {
	const date = new Date(time)
	return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
}

/** Says when the shown data may be old: the phone is offline, or the last reload failed. */
export function StaleNotice({ query }: { query: QueryState }) {
	const online = useOnline()
	if (!query.data || (online && !query.isError)) return null
	const when = query.dataUpdatedAt ? `last updated ${clock(query.dataUpdatedAt)}` : "showing saved data"
	return (
		<View style={styles.stale} accessibilityLiveRegion="polite">
			<Icon name={online ? "alert" : "offline"} size={16} color={colors.neutral} />
			<Txt v="caption" color={colors.neutral} style={{ flex: 1 }}>
				{online ? `Could not refresh, ${when}` : `Offline, ${when}`}
			</Txt>
			{online ? <TextLink label="Try again" onPress={() => void query.refetch()} /> : null}
		</View>
	)
}

/** Loading, failed or empty: shown in place of content. */
export function StateMessage({ title, text, icon = "document", action, onAction }: { title?: string; text: string; icon?: IconName; action?: string; onAction?: () => void }) {
	return (
		<View style={styles.state}>
			<View style={styles.stateIcon}>
				<Icon name={icon} size={24} color={colors.accent} />
			</View>
			{title ? <Txt v="name">{title}</Txt> : null}
			<Txt v="muted" align="center">
				{text}
			</Txt>
			{action && onAction ? <Button small kind="soft" label={action} onPress={onAction} style={{ marginTop: 6 }} /> : null}
		</View>
	)
}

export function Loading() {
	return (
		<View style={styles.state} accessibilityLabel="Loading" accessible>
			<ActivityIndicator color={colors.accent} size="large" />
		</View>
	)
}

/** Shows a spinner, an error with "Try again", or the content once there is data. Saved data stays visible on errors. */
export function QueryGate({ query, notFound, children }: { query: QueryState; notFound?: string; children: () => ReactNode }) {
	if (query.data !== undefined) return children()
	if (query.isError) {
		const missing = httpStatus(query.error) === 404
		return <StateMessage icon="alert" text={missing && notFound ? notFound : getErrorMessage(query.error)} action={missing ? undefined : "Try again"} onAction={() => void query.refetch()} />
	}
	return <Loading />
}

export function TabTitle({ title, over, note, right }: { title: string; over?: string; note?: string; right?: ReactNode }) {
	return (
		<View style={styles.tabTitle}>
			<View style={{ flex: 1 }}>
				{over ? <Txt v="muted">{over}</Txt> : null}
				<Txt v="title">{title}</Txt>
				{note ? (
					<Txt v="muted" numberOfLines={1} style={{ marginTop: 2 }}>
						{note}
					</Txt>
				) : null}
			</View>
			{right}
		</View>
	)
}

/** Back button, centred title and one optional action. `onBack` replaces leaving the screen. */
export function BackHeader({ title, over, right, onBack, icon = "back" }: { title: string; over?: string; right?: ReactNode; onBack?: () => void; icon?: "back" | "close" }) {
	const leave = () => (router.canGoBack() ? router.back() : router.replace("/"))
	return (
		<View style={styles.backHeader}>
			<View style={styles.backSlot}>
				<IconButton icon={icon} label={icon === "back" ? "Back" : "Close"} onPress={onBack ?? leave} />
			</View>
			<View style={{ flex: 1 }}>
				{over ? (
					<Txt v="caption" align="center" numberOfLines={1}>
						{over}
					</Txt>
				) : null}
				<Txt v="header" align="center" numberOfLines={1}>
					{title}
				</Txt>
			</View>
			<View style={[styles.backSlot, { alignItems: "flex-end" }]}>{right}</View>
		</View>
	)
}

/** Background, top safe area and the width limit for tablets. */
export function Screen({ children, header }: { children: ReactNode; header?: ReactNode }) {
	const insets = useSafeAreaInsets()
	const tabPage = useTabPage()
	// inside a tab page the shell draws the header (fixed, cross-fading), the top inset and the fade; the page is only its body
	useEffect(() => {
		tabPage?.publish(header ?? null)
	})
	// the scrolling view inside reports how far it has scrolled; nothing here needs it now, the fade is always on
	const report = useMemo(() => tabPage?.scroll ?? (() => {}), [tabPage])
	if (tabPage) {
		return (
			<ScrollContext.Provider value={report}>
				<View style={styles.screen}>
					<View style={styles.width}>{children}</View>
				</View>
			</ScrollContext.Provider>
		)
	}
	return (
		<ScrollContext.Provider value={report}>
			<View style={[styles.screen, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
				<View style={styles.width}>
					{header}
					<View style={{ flex: 1 }}>
						{children}
						{header ? <TopFade color={colors.ground} /> : null}
					</View>
				</View>
			</View>
		</ScrollContext.Provider>
	)
}

function useManualRefresh(refresh?: () => Promise<unknown>) {
	const [refreshing, setRefreshing] = useState(false)
	if (!refresh) return undefined
	return (
		<RefreshControl
			refreshing={refreshing}
			colors={[colors.accent]}
			tintColor={colors.accent}
			onRefresh={() => {
				setRefreshing(true)
				void refresh().finally(() => setRefreshing(false))
			}}
		/>
	)
}

/** A page that scrolls as a whole. Children are spaced 12 apart. */
export function ScrollPage({ children, refresh }: { children: ReactNode; refresh?: () => Promise<unknown> }) {
	const insets = useSafeAreaInsets()
	const control = useManualRefresh(refresh)
	const report = useScrollReport()
	return (
		<ScrollView
			showsVerticalScrollIndicator={false}
			showsHorizontalScrollIndicator={false}
			refreshControl={control}
			onScroll={(event) => report(event.nativeEvent.contentOffset.y)}
			scrollEventThrottle={16}
			keyboardShouldPersistTaps="handled"
			contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + 24 }]}
		>
			{children}
		</ScrollView>
	)
}

/** White bar fixed at the bottom, as on the invoice page. */
export function BottomBar({ children }: { children: ReactNode }) {
	const insets = useSafeAreaInsets()
	return <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>{children}</View>
}

interface FormPageProps {
	title: string
	onBack: () => void
	children: ReactNode
	footer: ReactNode
	right?: ReactNode
}

/** A form with its Save button always in reach, above the keyboard. Children are spaced 16 apart. */
export function FormPage({ title, onBack, children, footer, right }: FormPageProps) {
	const insets = useSafeAreaInsets()
	const report = useScrollReport()
	return (
		<Screen header={<BackHeader title={title} icon="close" onBack={onBack} right={right} />}>
			<KeyboardAwareScrollView
				showsVerticalScrollIndicator={false}
				showsHorizontalScrollIndicator={false}
				bottomOffset={110}
				onScroll={(event) => report(event.nativeEvent.contentOffset.y)}
				scrollEventThrottle={16}
				keyboardShouldPersistTaps="handled"
				style={{ flex: 1 }}
				contentContainerStyle={styles.form}
			>
				{children}
			</KeyboardAwareScrollView>
			<KeyboardStickyView offset={{ closed: 0, opened: Math.max(insets.bottom, 12) - 12 }}>
				<BottomBar>{footer}</BottomBar>
			</KeyboardStickyView>
		</Screen>
	)
}

interface ListPageProps<T> {
	header: ReactElement
	list: {
		query: QueryState & { hasNextPage: boolean; isFetchingNextPage: boolean; isPlaceholderData?: boolean; fetchNextPage: () => Promise<unknown> }
		rows: T[]
		total: number
	}
	renderRow: (row: T) => ReactElement
	empty: ReactElement
	gap?: number
	refresh?: () => Promise<unknown>
}

/** A long list that loads more while scrolling, with "Showing 20 of 134" and all waiting, empty and error states. */
export function ListPage<T extends { id: number }>({ header, list, renderRow, empty, gap = 10, refresh }: ListPageProps<T>) {
	const { query, rows, total } = list
	const control = useManualRefresh(refresh ?? query.refetch)
	const report = useScrollReport()
	// one component type for every render: an inline arrow is a new type each time, so React would remount every separator on each render
	const Separator = useMemo(() => {
		const Gap = () => <View style={{ height: gap }} />
		return Gap
	}, [gap])
	return (
		<FlatList
			// Android drops "clipped" rows of a list inside a view that slides sideways (the tab pager), so rows vanish and flicker mid-swipe
			removeClippedSubviews={false}
			showsVerticalScrollIndicator={false}
			showsHorizontalScrollIndicator={false}
			onScroll={(event) => report(event.nativeEvent.contentOffset.y)}
			scrollEventThrottle={16}
			data={rows}
			keyExtractor={(row) => String(row.id)}
			renderItem={({ item }) => renderRow(item)}
			refreshControl={control}
			keyboardShouldPersistTaps="handled"
			keyboardDismissMode="on-drag"
			contentContainerStyle={styles.listPage}
			ItemSeparatorComponent={Separator}
			onEndReachedThreshold={0.6}
			onEndReached={() => {
				if (query.hasNextPage && !query.isFetchingNextPage && !query.isError) void query.fetchNextPage()
			}}
			style={{ opacity: query.isPlaceholderData ? 0.6 : 1 }}
			ListHeaderComponent={
				<View style={styles.listHeader}>
					{header}
					<StaleNotice query={query} />
					{rows.length > 0 ? <Txt v="caption">{`Showing ${rows.length} of ${total}`}</Txt> : null}
				</View>
			}
			ListEmptyComponent={<QueryGate query={query}>{() => empty}</QueryGate>}
			ListFooterComponent={
				query.isFetchingNextPage ? (
					<ActivityIndicator color={colors.accent} style={{ marginVertical: 18 }} />
				) : query.hasNextPage && rows.length > 0 ? (
					<Button small kind="outline" label="Load more" onPress={() => void query.fetchNextPage()} style={{ marginTop: 14 }} />
				) : undefined
			}
		/>
	)
}

const styles = StyleSheet.create({
	card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, paddingHorizontal: 16, paddingVertical: 14 },
	cardHero: { borderRadius: radius.hero, padding: 20, paddingHorizontal: 20, paddingVertical: 20 },
	listRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, minHeight: 56 },
	divider: { borderTopWidth: 1, borderTopColor: colors.line },
	sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 34, marginTop: 4, marginBottom: -4 },
	detailRow: { flexDirection: "row", gap: 16, paddingVertical: 6, alignItems: "flex-start" },
	track: { height: 6, borderRadius: 3, overflow: "hidden" },
	notice: { flexDirection: "row", gap: 10, borderRadius: 16, padding: 14 },
	stale: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.neutralSoft, borderRadius: 12, paddingHorizontal: 12, minHeight: 38 },
	state: { alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 44, paddingHorizontal: 24 },
	stateIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: colors.accentSoft, alignItems: "center", justifyContent: "center", marginBottom: 6 },
	tabTitle: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, height: TAB_HEADER_HEIGHT, paddingHorizontal: SCREEN_PADDING },
	backHeader: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 72, paddingHorizontal: SCREEN_PADDING, paddingVertical: 10 },
	// both ends are the same width, so the title stays centred whatever the right side holds
	backSlot: { width: 44, minHeight: 44, justifyContent: "center" },
	screen: { flex: 1, backgroundColor: colors.ground },
	width: { flex: 1, width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center" },
	page: { paddingHorizontal: SCREEN_PADDING, paddingTop: TOP_FADE_HEIGHT, gap: 12 },
	form: { paddingHorizontal: SCREEN_PADDING, paddingTop: 6, paddingBottom: 24, gap: 16 },
	bottomBar: { flexDirection: "row", gap: 10, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.line, paddingHorizontal: SCREEN_PADDING, paddingTop: 12 },
	listPage: { paddingHorizontal: SCREEN_PADDING, paddingTop: TOP_FADE_HEIGHT, paddingBottom: 28 },
	listHeader: { gap: 12, marginBottom: 10 },
})
