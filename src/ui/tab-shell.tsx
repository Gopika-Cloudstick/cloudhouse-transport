import { Image } from "expo-image"
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { ReactNode } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { GestureDetector, usePanGesture } from "react-native-gesture-handler"
import Animated, { cancelAnimation, Easing, runOnJS, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated"
import type { SharedValue } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { colors, fonts, MAX_WIDTH, SCREEN_PADDING, TAB_HEADER_HEIGHT, TAB_LOGO_HEIGHT } from "@/theme/theme"
import { logoBacking, logoShape, useAccent, useBrand } from "@/theme/brand"
import { useBusinessLogo } from "@/hooks/queries"
import { useAppSelector } from "@/store/store"
import { initials } from "./controls"
import { FlowGradient, TopFade } from "./gradient"
import { Icon } from "./icon"
import type { IconName } from "./icon"
import { createHeaderStore, TabPageContext } from "./tab-page"
import type { HeaderStore, TabPageHost } from "./tab-page"
import { Txt } from "./text"

export interface ShellPage {
	key: string
	title: string
	icon: IconName
	/** Something this page puts at the right end of the logo row (Home's account button). Shown only while the page is. */
	corner?: () => ReactNode
	render: () => ReactNode
	/** Content scrolls straight under the header, without the soft fade the other pages have there. */
	noTopFade?: boolean
}

interface Props {
	pages: ShellPage[]
	/** The page the route is on. Changing it slides the pages and the dock. */
	index: number
	/** Called when a swipe settles on another page, or a dock item is pressed. */
	onSelect: (index: number) => void
}

const ITEM = 46
const GAP = 4
const BAR_PADDING = 8
const SETTLE = { duration: 380, easing: Easing.out(Easing.cubic) }
const PILL_TOP = 8
const PILL_HEIGHT = 46
/** Where the active icon sits from the pill's left edge, with its label after it. */
const ICON_AT = 25
const LABEL_AT = 44

/** 0 when `progress` is on page `i`, 1 one page away or more; the share of the dock item's "active" look. */
function weight(progress: number, i: number): number {
	"worklet"
	return Math.max(0, 1 - Math.abs(progress - i))
}

const seg = (x: number, a: number, b: number) => {
	"worklet"
	return Math.max(0, Math.min(1, (x - a) / (b - a)))
}
const lerp = (a: number, b: number, t: number) => {
	"worklet"
	return a + (b - a) * t
}
const easeInOut = (x: number) => {
	"worklet"
	return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2
}
/** Ease out with a small overshoot: the pill's leading edge runs a touch past, then settles. */
const overshoot = (x: number) => {
	"worklet"
	return 1 + 2.1 * Math.pow(x - 1, 3) + 1.1 * Math.pow(x - 1, 2)
}

/** Left edge of dock item `i` while the dock is at `progress`: items before it are idle width, the ones near `progress` are part-way to wide. */
function itemLeft(progress: number, i: number, extra: number): number {
	"worklet"
	let left = BAR_PADDING
	for (let j = 0; j < i; j++) left += ITEM + extra * weight(progress, j) + GAP
	return left
}

const clamp = (x: number, lo: number, hi: number) => {
	"worklet"
	return Math.max(lo, Math.min(hi, x))
}

/**
 * How much of page `i` shows (its header, its fade). A trip of one page is a plain slide between neighbours. A longer one (a tap on a far tab) slides
 * only between the page it left and the page it is going to, so the pages in between never flash past.
 */
function pageShare(p: number, from: number, to: number, i: number): number {
	"worklet"
	if (Math.abs(to - from) <= 1) return weight(p, i)
	const k = clamp((p - from) / (to - from), 0, 1)
	return i === from ? 1 - k : i === to ? k : 0
}

/** Where page `i` sits sideways, in pixels from its resting place, for the same trip. */
function pageOffset(p: number, from: number, to: number, i: number, width: number): number {
	"worklet"
	if (Math.abs(to - from) <= 1) return (i - p) * width
	const k = clamp((p - from) / (to - from), 0, 1)
	const dir = to > from ? 1 : -1
	if (i === from) return -dir * k * width
	if (i === to) return dir * (1 - k) * width
	return width * 10
}

/**
 * The pill's box for a trip from tab `from` to tab `to`, given the shared page position `p`. It keeps its size at rest. On the way, the edge it is
 * moving towards runs ahead with a small overshoot and the other edge follows, so it stretches a little and settles.
 * `k` is how far through the trip it is (0 to 1) and `dir` is 1 going to a later tab, -1 coming back.
 */
function pillBox(p: number, from: number, to: number, extra: number, count: number) {
	"worklet"
	const d = to - from
	const dir = d >= 0 ? 1 : -1
	const k = d === 0 ? 0 : clamp((p - from) / d, 0, 1)
	const lead = overshoot(seg(k, 0, 0.7))
	const lag = easeInOut(seg(k, 0.1, 1))
	const last = count - 1
	const atRight = clamp(from + d * (dir >= 0 ? lead : lag), 0, last)
	const atLeft = clamp(from + d * (dir >= 0 ? lag : lead), 0, last)
	const left = BAR_PADDING + atLeft * (ITEM + GAP)
	const right = BAR_PADDING + atRight * (ITEM + GAP) + ITEM + extra
	return { k, dir, left, width: Math.max(ITEM, right - left), squash: 1 + 0.07 * Math.sin(Math.PI * k) }
}

/**
 * The tab pages side by side, dragged with the finger, and the dock under them. Both follow one shared `progress` value (0 is the first page,
 * 1.5 is half way between the second and third), so the dock's active pill grows and fades with the finger instead of jumping when the swipe ends.
 */
export function TabShell({ pages, index, onSelect }: Props) {
	const count = pages.length
	const progress = useSharedValue(index)
	const startAt = useSharedValue(index)
	const width = useSharedValue(0)
	const dragging = useSharedValue(false)
	// the dock's current trip: it left tab `from` for tab `to`
	const from = useSharedValue(index)
	const to = useSharedValue(index)
	const insets = useSafeAreaInsets()
	const [measured, setMeasured] = useState(0)
	const [store] = useState(createHeaderStore)
	// one stable host per page, so a page re-rendering does not hand the shell a new context each time
	const keys = pages.map((page) => page.key).join("|")
	const hosts = useMemo(
		() => Object.fromEntries(pages.map((page) => [page.key, { publish: (header: ReactNode) => store.set(page.key, header), scroll: () => {} }])),
		// the page list is rebuilt every render; its keys are what matter
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[keys, store],
	)
	// the page the animation is heading for, so a route change that a swipe already set going does not restart it mid-slide (a visible hitch)
	const goal = useSharedValue(index)
	// the parent hands a new onSelect each render; the gesture keeps one stable function so it is not reconfigured on every render
	const selectRef = useRef(onSelect)
	useEffect(() => {
		selectRef.current = onSelect
	})
	const select = useCallback((next: number) => selectRef.current(next), [])

	// pages already visited stay mounted, so going back to one does not reload it
	const [seen, setSeen] = useState<number[]>([index])
	if (!seen.includes(index)) setSeen([...seen, index])
	// shortly after start every page is mounted once, so no page is built (and none shows blank) in the middle of a slide
	const [warm, setWarm] = useState(false)
	useEffect(() => {
		const timer = setTimeout(() => setWarm(true), 600)
		return () => clearTimeout(timer)
	}, [])

	// a route change (dock tap, link, back button) slides the pages; a swipe has already put them there
	useEffect(() => {
		if (dragging.get()) return
		if (goal.get() === index && to.get() === index) return
		// a swipe has already set its own trip; a tap or link starts one from where the dock is
		if (to.get() !== index) {
			from.set(Math.round(progress.get()))
			to.set(index)
		}
		goal.set(index)
		progress.set(withTiming(index, SETTLE))
	}, [index, dragging, progress, from, to, goal])

	const pan = usePanGesture({
		activeOffsetX: [-14, 14],
		failOffsetY: [-12, 12],
		// set up only once a real sideways drag starts: onBegin also fires on a plain tap, and resetting the trip there made a slide that was still
		// running (after a dock tap) switch to a one-page slide mid-way, flashing the pages in between
		onActivate: () => {
			"worklet"
			cancelAnimation(progress)
			startAt.set(progress.get())
			from.set(Math.round(progress.get()))
			to.set(Math.round(progress.get()))
			dragging.set(true)
		},
		onUpdate: (event) => {
			"worklet"
			const pageWidth = width.get()
			if (pageWidth === 0) return
			const raw = startAt.get() - event.translationX / pageWidth
			const last = count - 1
			// a little give past the first and last page, then it resists
			const at = raw < 0 ? raw * 0.3 : raw > last ? last + (raw - last) * 0.3 : raw
			progress.set(at)
			// the trip is one page, towards whichever side the finger has pulled
			const origin = from.get()
			to.set(at > origin ? Math.min(origin + 1, last) : at < origin ? Math.max(origin - 1, 0) : origin)
		},
		onDeactivate: (event) => {
			"worklet"
			dragging.set(false)
			const pageWidth = width.get()
			if (pageWidth === 0) return
			const base = Math.round(startAt.get())
			const projected = progress.get() - (event.velocityX / pageWidth) * 0.18
			const target = Math.min(Math.min(count - 1, base + 1), Math.max(Math.max(0, base - 1), Math.round(projected)))
			// a swipe that springs back ends its trip where it began, so the next trip does not start from a stale one
			to.set(target)
			goal.set(target)
			progress.set(withTiming(target, SETTLE))
			runOnJS(select)(target)
		},
	})

	return (
		<View style={[styles.shell, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
			<GestureDetector gesture={pan}>
				<View style={styles.body} collapsable={false}>
					{/* the logo is the shell's own: one place on every page, never moving or fading */}
					<View style={styles.logoBar}>
						<TopLogo />
						{pages.map((page, i) => (page.corner ? <CornerLayer key={page.key} corner={page.corner} i={i} progress={progress} from={from} to={to} live={i === index} /> : null))}
					</View>
					{/* fixed: the headers do not slide, they fade into one another */}
					<View style={styles.headerBox}>
						{pages.map((page, i) => (
							<HeaderLayer key={page.key} pageKey={page.key} i={i} store={store} progress={progress} from={from} to={to} live={i === index} />
						))}
					</View>
					<View
						testID="tab-stage"
						style={styles.stage}
						onLayout={(event) => {
							const next = event.nativeEvent.layout.width
							width.set(next)
							setMeasured(next)
						}}
					>
						{measured > 0 ? (
							<View style={styles.row}>
								{pages.map((page, i) => (
									<PageSlot key={page.key} i={i} width={measured} active={i === index} progress={progress} from={from} to={to}>
										{/* the page the route is on, its neighbours (so a swipe shows them at once) and the ones seen before */}
										{warm || Math.abs(i - index) <= 1 || seen.includes(i) ? <PageBody host={hosts[page.key]} render={page.render} /> : null}
										{page.noTopFade ? null : <TopFade color={colors.ground} />}
									</PageSlot>
								))}
							</View>
						) : null}
					</View>
				</View>
			</GestureDetector>
			<Dock pages={pages} progress={progress} from={from} to={to} onPress={select} />
		</View>
	)
}

/**
 * A page's body. It renders once per host and then only when its own state or data changes: a swipe or tab change re-renders the shell, and without
 * this every mounted page (and, through its header, every header layer) would re-render with it. The page builders capture nothing that changes.
 */
const PageBody = memo(
	function PageBody({ host, render }: { host: TabPageHost; render: () => ReactNode }) {
		return <TabPageContext.Provider value={host}>{render()}</TabPageContext.Provider>
	},
	(prev, next) => prev.host === next.host,
)

/** The corner content, rendered once like the page bodies. */
const CornerBody = memo(
	function CornerBody({ corner }: { corner: () => ReactNode }) {
		return <>{corner()}</>
	},
	() => true,
)

/** One page, laid over the others and slid sideways by the trip the dock is on. */
function PageSlot({ i, width, active, progress, from, to, children }: { i: number; width: number; active: boolean; children: ReactNode } & TripProps) {
	const style = useAnimatedStyle(() => ({ transform: [{ translateX: pageOffset(progress.get(), from.get(), to.get(), i, width) }] }))
	return (
		<Animated.View style={[styles.slot, { width }, style]} accessibilityElementsHidden={!active} importantForAccessibility={active ? "auto" : "no-hide-descendants"}>
			{children}
		</Animated.View>
	)
}

interface LayerProps {
	pageKey: string
	i: number
	store: HeaderStore
	progress: SharedValue<number>
	from: SharedValue<number>
	to: SharedValue<number>
	live: boolean
}

/** A page's button at the right end of the logo row: it fades with its page's header and sits level with the logo. */
function CornerLayer({ corner, i, progress, from, to, live }: Omit<LayerProps, "store" | "pageKey"> & { corner: () => ReactNode }) {
	const fade = useAnimatedStyle(() => ({ opacity: seg(pageShare(progress.get(), from.get(), to.get(), i), 0.55, 1) }))
	return (
		<Animated.View pointerEvents={live ? "auto" : "none"} style={[styles.corner, fade]}>
			<CornerBody corner={corner} />
		</Animated.View>
	)
}

/** One page's header, laid over the others and faded in as that page comes into view. */
function HeaderLayer({ pageKey, i, store, progress, from, to, live }: LayerProps) {
	// listens to its own page's header only, so one page publishing does not re-render every other header
	const header = useSyncExternalStore(store.subscribe, () => store.get(pageKey))
	const fade = useAnimatedStyle(() => ({
		// the old header is gone before the new one starts to show, so the two titles are never on screen together
		opacity: seg(pageShare(progress.get(), from.get(), to.get(), i), 0.55, 1),
	}))
	return (
		<Animated.View pointerEvents={live ? "auto" : "none"} style={[styles.layer, fade]}>
			<View style={styles.layerWidth}>{header}</View>
		</Animated.View>
	)
}

interface TripProps {
	progress: SharedValue<number>
	from: SharedValue<number>
	to: SharedValue<number>
}

function Dock({ pages, progress, from, to, onPress }: TripProps & { pages: ShellPage[]; onPress: (index: number) => void }) {
	const insets = useSafeAreaInsets()
	const [barWidth, setBarWidth] = useState(0)
	const flow = useSharedValue(0)
	const count = pages.length
	const extra = Math.max(0, barWidth - BAR_PADDING * 2 - count * ITEM - (count - 1) * GAP)
	const pillWidth = ITEM + extra

	// the colour inside the pill drifts slowly, back and forth
	useEffect(() => {
		flow.set(withRepeat(withTiming(1, { duration: 7000, easing: Easing.inOut(Easing.sin) }), -1, true))
	}, [flow])

	const pill = useAnimatedStyle(() => {
		const box = pillBox(progress.get(), from.get(), to.get(), extra, count)
		return { left: box.left, width: box.width, transform: [{ scaleY: box.squash }] }
	})
	const drift = useAnimatedStyle(() => ({ transform: [{ translateX: -flow.get() * 0.36 * pillWidth }] }))

	return (
		<View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 14), paddingLeft: Math.max(insets.left, 16), paddingRight: Math.max(insets.right, 16) }]}>
			<View accessibilityRole="tablist" style={styles.bar} onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}>
				{barWidth > 0 ? (
					<>
						<Animated.View pointerEvents="none" style={[styles.pill, pill]}>
							<Animated.View style={[styles.drift, { width: pillWidth * 2 }, drift]}>
								<FlowGradient width={pillWidth * 2} height={PILL_HEIGHT} />
							</Animated.View>
						</Animated.View>
						{pages.map((page, i) => (
							<PillLabel key={page.key} title={page.title} i={i} extra={extra} progress={progress} from={from} to={to} />
						))}
						{pages.map((page, i) => (
							<DockItem key={page.key} page={page} i={i} extra={extra} progress={progress} onPress={() => onPress(i)} />
						))}
					</>
				) : null}
			</View>
		</View>
	)
}

/**
 * One page's name inside the pill. It never slides sideways: the old name fades out and the next fades in, in place. After a right swipe (back a page)
 * the name moves straight up as it arrives, after a left swipe (forward) straight down. Only the pages the trip starts and ends on show a name.
 */
function PillLabel({ title, i, extra, progress, from, to }: { title: string; i: number; extra: number } & TripProps) {
	const onAccent = useAccent().onAccent
	const style = useAnimatedStyle(() => {
		const f = from.get()
		const t = to.get()
		const d = t - f
		const k = d === 0 ? 0 : clamp((progress.get() - f) / d, 0, 1)
		const shown = d === 0 ? (i === f ? 1 : 0) : i === f ? 1 - seg(k, 0.02, 0.2) : i === t ? seg(k, 0.78, 0.96) : 0
		// it sits where its own icon is (not on the pill's edges, which run ahead), so it can never land on another tab's icon
		return { opacity: shown, left: itemLeft(progress.get(), i, extra) + LABEL_AT, transform: [{ translateY: (d >= 0 ? -6 : 6) * (1 - shown) }] }
	})
	return (
		<Animated.View pointerEvents="none" style={[styles.label, style]}>
			<Txt v="label" color={onAccent} numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ fontFamily: fonts.bold }}>
				{title}
			</Txt>
		</Animated.View>
	)
}

interface ItemProps {
	page: ShellPage
	i: number
	extra: number
	progress: SharedValue<number>
	onPress: () => void
}

/** One dock item: its icon travels with the pill (centred when idle, at the pill's left when active), and its tap area follows it. */
function DockItem({ page, i, extra, progress, onPress }: ItemProps) {
	const onAccent = useAccent().onAccent
	const area = useAnimatedStyle(() => {
		const p = progress.get()
		return { left: itemLeft(p, i, extra), width: ITEM + extra * weight(p, i) }
	})
	const icon = useAnimatedStyle(() => {
		const p = progress.get()
		const left = itemLeft(p, i, extra)
		const w = weight(p, i)
		return { left: lerp(left + (ITEM + extra * w) / 2, left + ICON_AT, w) - 11 }
	})
	const idle = useAnimatedStyle(() => ({ opacity: 1 - weight(progress.get(), i) }))
	const on = useAnimatedStyle(() => ({ opacity: weight(progress.get(), i) }))
	return (
		<>
			<Animated.View style={[styles.icon, icon]} pointerEvents="none">
				<Animated.View style={[StyleSheet.absoluteFill, idle]}>
					<Icon name={page.icon} size={22} color={colors.tabIdle} />
				</Animated.View>
				<Animated.View style={[StyleSheet.absoluteFill, on]}>
					<Icon name={page.icon} size={22} color={onAccent} />
				</Animated.View>
			</Animated.View>
			<Animated.View style={[styles.area, area]}>
				<Pressable accessibilityRole="tab" accessibilityLabel={page.title} onPress={onPress} style={StyleSheet.absoluteFill} />
			</Animated.View>
		</>
	)
}

/**
 * The logo at the top of every tab: the business's own when CloudHouse has given it one in the Super Admin console (drawn with the backing and shape
 * chosen there), its initials in its colours when "Letters avatar" is on and it has no logo, else the Cloudhouse Transport logo.
 */
function TopLogo() {
	const brand = useBrand()
	const accent = useAccent()
	const name = useAppSelector((state) => state.auth.user?.business?.name ?? "")
	const logo = useBusinessLogo().data
	const label = brand?.short_name || name
	if (logo) {
		const backing = logoBacking(brand)
		const wide = logoShape(brand) === "wide"
		return (
			<View style={[styles.brandLogo, wide ? styles.brandLogoWide : styles.brandLogoSquare, backing ? { backgroundColor: backing, padding: 4 } : null]}>
				<Image source={{ uri: logo }} style={styles.brandLogoImage} contentFit="contain" accessibilityLabel={label || "Business logo"} />
			</View>
		)
	}
	if (brand?.logo_avatar && accent.branded) {
		return (
			<View accessible accessibilityLabel={label} style={[styles.brandLogo, styles.brandLogoSquare, { backgroundColor: accent.accent, alignItems: "center", justifyContent: "center" }]}>
				<Txt v="label" color={accent.onAccent} style={{ fontFamily: fonts.bold }} maxFontSizeMultiplier={1}>
					{initials(label)}
				</Txt>
			</View>
		)
	}
	return <Image source={require("../../assets/logo.png")} style={styles.logo} contentFit="contain" accessibilityLabel="Cloudhouse Transport" />
}

const styles = StyleSheet.create({
	brandLogo: { height: 37, borderRadius: 10, overflow: "hidden" },
	brandLogoSquare: { width: 37 },
	brandLogoWide: { width: 120 },
	brandLogoImage: { width: "100%", height: "100%" },
	shell: { flex: 1, backgroundColor: colors.ground },
	body: { flex: 1 },
	// marginTop: room below the status bar, so the 44-high account circle on Home does not touch it
	logoBar: { height: TAB_LOGO_HEIGHT, marginTop: 10, width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", justifyContent: "center", paddingHorizontal: SCREEN_PADDING },
	logo: { width: 76, height: 37 },
	corner: { position: "absolute", right: SCREEN_PADDING, top: 0, bottom: 0, justifyContent: "center" },
	headerBox: { height: TAB_HEADER_HEIGHT },
	layer: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
	layerWidth: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center" },
	stage: { flex: 1, overflow: "hidden" },
	row: { flex: 1 },
	slot: { position: "absolute", top: 0, bottom: 0, left: 0 },
	wrap: { backgroundColor: colors.ground, paddingTop: 8, alignItems: "center" },
	bar: { width: "100%", maxWidth: 520, height: 62, backgroundColor: colors.ink, borderRadius: 31, boxShadow: "0 12px 28px rgba(20,18,58,0.30)" },
	pill: { position: "absolute", top: PILL_TOP, height: PILL_HEIGHT, borderRadius: PILL_HEIGHT / 2, overflow: "hidden", boxShadow: "0 6px 18px rgba(225,16,124,0.35)" },
	drift: { position: "absolute", left: 0, top: 0, height: PILL_HEIGHT },
	label: { position: "absolute", top: PILL_TOP, height: PILL_HEIGHT, justifyContent: "center" },
	icon: { position: "absolute", top: 20, width: 22, height: 22 },
	area: { position: "absolute", top: PILL_TOP, height: PILL_HEIGHT },
})
