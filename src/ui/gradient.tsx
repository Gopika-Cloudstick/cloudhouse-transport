import { useId, useState } from "react"
import type { ReactNode } from "react"
import { StyleSheet, View } from "react-native"
import type { LayoutChangeEvent, StyleProp, ViewStyle } from "react-native"
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg"

import { gradients, TOP_FADE_HEIGHT } from "@/theme/theme"
import type { GradientKind } from "@/theme/theme"
import { useAccent } from "@/theme/brand"

/** Safe in an SVG id: React's useId returns colons. */
function useSvgId(): string {
	return `g${useId().replace(/[^a-zA-Z0-9]/g, "")}`
}

/**
 * Both components draw at the measured size in pixels. Percentage sizes inside the SVG leave a bare strip along one edge on some
 * Android phones (the gradient looked cut off like a line), so nothing here depends on them.
 */
function useSize() {
	const [size, setSize] = useState({ width: 0, height: 0 })
	const onLayout = (event: LayoutChangeEvent) => {
		const { width, height } = event.nativeEvent.layout
		setSize((old) => (old.width === width && old.height === height ? old : { width, height }))
	}
	return { ...size, onLayout }
}

interface GradientProps {
	kind?: GradientKind
	style?: StyleProp<ViewStyle>
	children?: ReactNode
}

/** The logo gradient as a fill. Give it a size and a radius through `style`; with `StyleSheet.absoluteFill` it paints behind its parent's content. */
export function Gradient({ kind = "brand", style, children }: GradientProps) {
	const id = useSvgId()
	const { width, height, onLayout } = useSize()
	const look = gradients[kind]
	return (
		<View pointerEvents={children ? "auto" : "none"} onLayout={onLayout} style={[{ overflow: "hidden" }, style]}>
			{width > 0 && height > 0 ? (
				<Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
					<Defs>
						<LinearGradient id={id} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={width} y2={look.diagonal ? height : 0}>
							{look.colors.map((color, index) => (
								<Stop key={color + index} offset={look.locations[index]} stopColor={color} />
							))}
						</LinearGradient>
					</Defs>
					<Rect x={0} y={0} width={width} height={height} fill={`url(#${id})`} />
				</Svg>
			) : null}
			{children}
		</View>
	)
}

/** A dark gradient for the big cards: the base colour with violet, magenta and a little amber bleeding in from the top right (a
 * branded business's own colours instead, see theme/brand.ts). */
export function Glow({ base }: { base: string }) {
	const id = useSvgId()
	const { width, height, onLayout } = useSize()
	const glow = useAccent().glow
	const spots = [
		{ name: "v", cx: width * 0.72, cy: -height * 0.08, r: width * 0.75, color: glow[0], opacity: 0.75 },
		{ name: "m", cx: width * 0.98, cy: height * 0.05, r: width * 0.5, color: glow[1], opacity: 0.4 },
		{ name: "o", cx: width * 1.02, cy: height * 0.42, r: width * 0.34, color: glow[2], opacity: 0.2 },
	]
	return (
		<View pointerEvents="none" onLayout={onLayout} style={[StyleSheet.absoluteFill, { backgroundColor: base }]}>
			{width > 0 && height > 0 ? (
				<Svg width={width} height={height}>
					<Defs>
						{spots.map((spot) => (
							<RadialGradient key={spot.name} id={`${id}${spot.name}`} gradientUnits="userSpaceOnUse" cx={spot.cx} cy={spot.cy} r={spot.r} fx={spot.cx} fy={spot.cy}>
								<Stop offset="0" stopColor={spot.color} stopOpacity={spot.opacity} />
								<Stop offset="1" stopColor={spot.color} stopOpacity={0} />
							</RadialGradient>
						))}
					</Defs>
					{spots.map((spot) => (
						<Rect key={spot.name} x={0} y={0} width={width} height={height} fill={`url(#${id}${spot.name})`} />
					))}
				</Svg>
			) : null}
		</View>
	)
}

// a cosine ease from solid at the line to clear: flat at both ends and many stops between, so no seam or step shows
const FADE_STOPS = [
	[0, 1],
	[0.083, 0.983],
	[0.167, 0.933],
	[0.25, 0.854],
	[0.333, 0.75],
	[0.417, 0.629],
	[0.5, 0.5],
	[0.583, 0.371],
	[0.667, 0.25],
	[0.75, 0.146],
	[0.833, 0.067],
	[0.917, 0.017],
	[1, 0],
] as const

/**
 * A soft dissolve from `color` to clear under a fixed header, always on at full strength: content that scrolls up into it melts away with no hard cut, and there is no line.
 * Pages leave TOP_FADE_HEIGHT of room under the header, so at rest it covers nothing.
 */
export function TopFade({ color, height = TOP_FADE_HEIGHT }: { color: string; height?: number }) {
	const id = useSvgId()
	const { width, onLayout } = useSize()
	return (
		<View testID="top-fade" pointerEvents="none" onLayout={onLayout} style={{ position: "absolute", top: 0, left: 0, right: 0, height }}>
			{width > 0 ? (
				<Svg width={width} height={height}>
					<Defs>
						<LinearGradient id={id} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={0} y2={height}>
							{FADE_STOPS.map(([offset, opacity]) => (
								<Stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />
							))}
						</LinearGradient>
					</Defs>
					<Rect x={0} y={0} width={width} height={height} fill={`url(#${id})`} />
				</Svg>
			) : null}
		</View>
	)
}

/**
 * The logo gradient laid out to loop (violet, magenta, amber, magenta, violet; a branded business's own colours instead) across a width twice the
 * window that shows it, so the window can slide along it and the colour appears to flow. Drawn at a fixed pixel size, so it is not redrawn while it moves.
 */
export function FlowGradient({ width, height }: { width: number; height: number }) {
	const id = useSvgId()
	const flow = useAccent().flow
	const stops = [
		[0, flow[0]],
		[0.29, flow[1]],
		[0.5, flow[2]],
		[0.71, flow[3]],
		[1, flow[4]],
	] as const
	return (
		<Svg width={width} height={height}>
			<Defs>
				<LinearGradient id={id} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={width} y2={0}>
					{stops.map(([offset, color]) => (
						<Stop key={offset} offset={offset} stopColor={color} />
					))}
				</LinearGradient>
			</Defs>
			<Rect x={0} y={0} width={width} height={height} fill={`url(#${id})`} />
		</Svg>
	)
}
