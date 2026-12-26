import { act, fireEvent, render, screen } from "@testing-library/react-native"
import type { ReactNode, Ref } from "react"
import { Dimensions, Keyboard } from "react-native"
import { Provider } from "react-redux"

import { SignInScreen } from "@/features/auth/sign-in-screen"
import { store } from "@/store/store"

const mockScrollTo = jest.fn()
const mockListeners: Record<string, (event: { height: number }) => void> = {}
jest.mock("react-native-keyboard-controller", () => {
	const { useImperativeHandle } = require("react")
	const { View } = require("react-native")
	return {
		KeyboardEvents: {
			addListener: (name: string, listener: (event: { height: number }) => void) => {
				mockListeners[name] = listener
				return { remove: () => undefined }
			},
		},
		KeyboardAwareScrollView: ({ ref, children, testID, onLayout }: { ref: Ref<unknown>; children: ReactNode; testID: string; onLayout: () => void }) => {
			useImperativeHandle(ref, () => ({ scrollTo: mockScrollTo }))
			return (
				<View testID={testID} onLayout={onLayout}>
					{children}
				</View>
			)
		},
	}
})
// a text box whose place in the form is known: the test renderer has no layout of its own
jest.mock("@/ui/fields", () => {
	const { Pressable } = require("react-native")
	const field = (top: number) =>
		function Field({ inputRef, label, onFocus }: { inputRef: { current: unknown }; label: string; onFocus: () => void }) {
			inputRef.current = { measureLayout: (_to: unknown, done: (x: number, y: number, width: number, height: number) => void) => done(0, top, 350, 50) }
			return <Pressable accessibilityLabel={label} onPress={onFocus} />
		}
	return { TextField: field(100), PasswordField: field(180) }
})

const WINDOW = Dimensions.get("window").height
const layout = (id: string, height: number, y = 0) => fireEvent(screen.getByTestId(id), "layout", { nativeEvent: { layout: { x: 0, y, width: 400, height } } })

beforeEach(async () => {
	mockScrollTo.mockClear()
	jest.spyOn(Keyboard, "metrics").mockReturnValue({ screenX: 0, screenY: 192, width: 400, height: 300 })
	await render(
		<Provider store={store}>
			<SignInScreen />
		</Provider>,
	)
	await layout("sign-in-scroll", WINDOW - 60)
	await fireEvent.press(screen.getByLabelText("Email"))
})

it("scrolls to the Sign in button when Android shrinks the page for the keyboard", async () => {
	expect(mockScrollTo).not.toHaveBeenCalled()
	// the page left above the keyboard ends 10 below the email box: 32 sheet padding + 150, and the button is further down
	await layout("sign-in-scroll", 192)
	// the room kept below the box (110 until the button has been measured) is what has to come into view
	expect(mockScrollTo).toHaveBeenLastCalledWith({ y: 32 + 150 + 110 - 192, animated: true })
})

it("keeps the focused box and its label in view when there is no room for the button too", async () => {
	await layout("sign-in-scroll", 120)
	// box top at 32 + 100, with 30 above it for the label
	expect(mockScrollTo).toHaveBeenLastCalledWith({ y: 32 + 100 - 30, animated: true })
})

it("scrolls to the Sign in button above a keyboard that covers the page without shrinking it", async () => {
	await act(async () => mockListeners.keyboardDidShow({ height: 300 }))
	expect(mockScrollTo).toHaveBeenLastCalledWith({ y: 32 + 150 + 110 - 192, animated: true })
})

it("does not scroll while the keyboard is closed", async () => {
	await fireEvent.press(screen.getByLabelText("Password"))
	expect(mockScrollTo).not.toHaveBeenCalled()
})
