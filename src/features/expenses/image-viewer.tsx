import { Image } from "expo-image"
import { StyleSheet, View } from "react-native"
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler"
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { IconButton } from "@/ui/controls"
import { Overlay, useOverlayProgress } from "@/ui/overlay"
import { Txt } from "@/ui/text"

const MAX_ZOOM = 5

interface Props {
	uri: string
	name: string
	onClose: () => void
	onShare: () => void
}

/** A receipt photo over the whole screen: pinch or double tap to zoom, drag to move. */
export function ImageViewer(props: Props) {
	return (
		<Overlay onBack={props.onClose}>
			<Viewer {...props} />
		</Overlay>
	)
}

/** Rendered inside the overlay host, so it can fade out after it has been closed. */
function Viewer({ uri, name, onClose, onShare }: Props) {
	const progress = useOverlayProgress()
	const fade = useAnimatedStyle(() => ({ opacity: progress.value }))
	const insets = useSafeAreaInsets()
	const scale = useSharedValue(1)
	const startScale = useSharedValue(1)
	const x = useSharedValue(0)
	const y = useSharedValue(0)
	const startX = useSharedValue(0)
	const startY = useSharedValue(0)

	const reset = () => {
		"worklet"
		scale.value = withTiming(1)
		x.value = withTiming(0)
		y.value = withTiming(0)
	}
	const pinch = Gesture.Pinch()
		.onStart(() => {
			startScale.value = scale.value
		})
		.onUpdate((event) => {
			scale.value = Math.min(MAX_ZOOM, Math.max(0.8, startScale.value * event.scale))
		})
		.onEnd(() => {
			if (scale.value <= 1) reset()
		})
	const pan = Gesture.Pan()
		.onStart(() => {
			startX.value = x.value
			startY.value = y.value
		})
		.onUpdate((event) => {
			if (scale.value <= 1) return
			x.value = startX.value + event.translationX
			y.value = startY.value + event.translationY
		})
	const doubleTap = Gesture.Tap()
		.numberOfTaps(2)
		.onEnd(() => {
			if (scale.value > 1) reset()
			else scale.value = withTiming(2.5)
		})
	const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }] }))

	return (
		<Animated.View style={[styles.fill, fade]}>
			<GestureHandlerRootView style={styles.screen} accessibilityViewIsModal>
				<GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
					<Animated.View style={[StyleSheet.absoluteFill, style]}>
						<Image source={{ uri }} contentFit="contain" accessibilityLabel={name} cachePolicy="none" style={StyleSheet.absoluteFill} />
					</Animated.View>
				</GestureDetector>
				<View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
					<IconButton icon="close" label="Close" onPress={onClose} />
					<Txt v="strong" color="#FFFFFF" align="center" numberOfLines={1} style={{ flex: 1 }}>
						{name}
					</Txt>
					<IconButton icon="share" label={`Share ${name}`} onPress={onShare} />
				</View>
			</GestureHandlerRootView>
		</Animated.View>
	)
}

const styles = StyleSheet.create({
	fill: { flex: 1 },
	screen: { flex: 1, backgroundColor: "#05080F", overflow: "hidden" },
	bar: { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 10, backgroundColor: "rgba(5,8,15,0.6)" },
})
