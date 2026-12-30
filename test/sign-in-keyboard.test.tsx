import { act, render, screen } from "@testing-library/react-native"
import { Keyboard } from "react-native"
import { Provider } from "react-redux"

import { SignInScreen } from "@/features/auth/sign-in-screen"
import { store } from "@/store/store"

const mockListeners: Record<string, () => void> = {}
jest.mock("react-native-keyboard-controller", () => ({
	...require("react-native-keyboard-controller/jest"),
	KeyboardEvents: {
		addListener: (name: string, listener: () => void) => {
			mockListeners[name] = listener
			return { remove: () => undefined }
		},
	},
}))

const nativeListeners: Record<string, () => void> = {}

beforeEach(async () => {
	jest.spyOn(Keyboard, "addListener").mockImplementation((name, listener) => {
		nativeListeners[name] = listener as () => void
		return { remove: () => undefined } as ReturnType<typeof Keyboard.addListener>
	})
	await render(
		<Provider store={store}>
			<SignInScreen />
		</Provider>,
	)
})

const expectCompact = (compact: boolean) => {
	expect(screen.queryByTestId("sign-in-brand-compact") !== null).toBe(compact)
	expect(screen.queryByTestId("sign-in-brand") === null).toBe(compact)
}

it("shrinks the header while the keyboard is open and restores it afterwards", async () => {
	expectCompact(false)
	await act(async () => mockListeners.keyboardWillShow())
	expectCompact(true)
	expect(screen.getByLabelText("Email")).toBeOnTheScreen()
	await act(async () => mockListeners.keyboardWillHide())
	expectCompact(false)
})

it("shrinks the header when only React Native reports the keyboard", async () => {
	await act(async () => nativeListeners.keyboardDidShow())
	expectCompact(true)
	await act(async () => nativeListeners.keyboardDidHide())
	expectCompact(false)
})

it("keeps the header outside the scrolling area", async () => {
	expect(screen.getByTestId("sign-in-scroll")).not.toContainElement(screen.getByTestId("sign-in-brand"))
})
