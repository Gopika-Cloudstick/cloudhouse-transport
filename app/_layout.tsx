import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from "@expo-google-fonts/inter"
import { SpaceGrotesk_500Medium, SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold } from "@expo-google-fonts/space-grotesk"
import { focusManager, QueryClientProvider } from "@tanstack/react-query"
import { useFonts } from "expo-font"
import { SplashScreen, Stack } from "expo-router"
import { StatusBar } from "expo-status-bar"
import { useEffect } from "react"
import { AppState } from "react-native"
import { GestureHandlerRootView } from "react-native-gesture-handler"
import { KeyboardProvider } from "react-native-keyboard-controller"
import { Provider } from "react-redux"

import { apiUrlProblem } from "@/core/http/config"
import { checkExpiry, refreshSession, startSession } from "@/features/auth/session"
import { SignInScreen } from "@/features/auth/sign-in-screen"
import { queryClient } from "@/hooks/query-client"
import { useOnline } from "@/hooks/use-online"
import { store, useAppSelector } from "@/store/store"
import { colors } from "@/theme/theme"
import { ConfirmHost, ToastHost } from "@/ui/hosts"
import { Screen, StateMessage } from "@/ui/layout"
import { OverlayHost } from "@/ui/overlay"
import { PhoneFrame, wantsPhoneFrame } from "@/ui/phone-frame"

void SplashScreen.preventAutoHideAsync()

/** In a desktop browser (the console's "Login as" window) the app is shown as a phone; everywhere else it is the app itself. */
export default function RootLayout() {
	return wantsPhoneFrame() ? <PhoneFrame /> : <AppRoot />
}

function AppRoot() {
	const [fontsLoaded, fontError] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, SpaceGrotesk_500Medium, SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold })
	return (
		<GestureHandlerRootView style={{ flex: 1 }}>
			{/* draw under the status and navigation bars: otherwise Android leaves white strips above and below the screen */}
			<KeyboardProvider statusBarTranslucent navigationBarTranslucent>
				<Provider store={store}>
					<QueryClientProvider client={queryClient}>
						<App fontsReady={fontsLoaded || fontError !== null} />
					</QueryClientProvider>
				</Provider>
			</KeyboardProvider>
		</GestureHandlerRootView>
	)
}

function App({ fontsReady }: { fontsReady: boolean }) {
	const { status, locked } = useAppSelector((state) => state.auth)
	const online = useOnline()
	const ready = fontsReady && status !== "starting"

	useEffect(() => {
		void startSession()
		const subscription = AppState.addEventListener("change", (state) => {
			focusManager.setFocused(state === "active")
			if (state !== "active") return
			checkExpiry()
			void refreshSession()
		})
		return () => subscription.remove()
	}, [])

	// back on a network: replace the saved data with fresh data
	useEffect(() => {
		if (online) void queryClient.invalidateQueries()
	}, [online])

	useEffect(() => {
		if (ready) SplashScreen.hide()
	}, [ready])

	if (!ready) return null
	const problem = apiUrlProblem()
	if (problem) {
		return (
			<Screen>
				<StateMessage icon="alert" title="The app is not set up" text={problem} />
			</Screen>
		)
	}
	return (
		<OverlayHost notice={<ToastHost />} cover={locked ? <SignInScreen again /> : null}>
			<StatusBar style={locked || status === "signedOut" ? "light" : "dark"} />
			<Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.ground }, animation: "fade" }}>
				<Stack.Protected guard={status === "signedIn"}>
					<Stack.Screen name="(app)" />
				</Stack.Protected>
				<Stack.Protected guard={status === "signedOut"}>
					<Stack.Screen name="login" />
				</Stack.Protected>
			</Stack>
			<ConfirmHost />
		</OverlayHost>
	)
}
