import { act, fireEvent, render, screen } from "@testing-library/react-native"
import { useState } from "react"
import { BackHandler, Pressable, Text } from "react-native"

import { CLOSE_MS, OverlayHost } from "@/ui/overlay"
import { Sheet } from "@/ui/sheet"

// The overlay host keeps a closed sheet on screen while it animates out, then removes it.

let backHandlers: (() => boolean)[] = []

beforeEach(() => {
	jest.useFakeTimers()
	backHandlers = []
	jest.spyOn(BackHandler, "addEventListener").mockImplementation((_event, handler) => {
		backHandlers.push(handler as () => boolean)
		return { remove: () => void (backHandlers = backHandlers.filter((other) => other !== handler)) }
	})
})
afterEach(() => {
	jest.useRealTimers()
	jest.restoreAllMocks()
})

const pressBack = () => act(() => void backHandlers.at(-1)?.())
const finishClosing = () => act(() => void jest.advanceTimersByTime(CLOSE_MS + 50))

function Owner({ locked = false }: { locked?: boolean }) {
	const [open, setOpen] = useState<"" | "first" | "second">("")
	return (
		<>
			<Pressable accessibilityRole="button" onPress={() => setOpen("first")}>
				<Text>Open first</Text>
			</Pressable>
			{open === "first" ? (
				<Sheet title="First sheet" onClose={() => setOpen("")} locked={locked}>
					<Pressable accessibilityRole="button" onPress={() => setOpen("second")}>
						<Text>Go to second</Text>
					</Pressable>
				</Sheet>
			) : null}
			{open === "second" ? (
				<Sheet title="Second sheet" onClose={() => setOpen("")}>
					<Text>Second body</Text>
				</Sheet>
			) : null}
		</>
	)
}

const show = (locked?: boolean) =>
	render(
		<OverlayHost notice={null} cover={null}>
			<Owner locked={locked} />
		</OverlayHost>,
	)

describe("overlay host", () => {
	it("keeps a closed sheet on screen until its closing animation ends, then removes it", async () => {
		await show()
		await fireEvent.press(screen.getByText("Open first"))
		expect(screen.getByText("First sheet")).toBeOnTheScreen()

		await pressBack()
		// still drawn while it slides away
		expect(screen.getByText("First sheet", { includeHiddenElements: true })).toBeOnTheScreen()
		await finishClosing()
		expect(screen.queryByText("First sheet", { includeHiddenElements: true })).toBeNull()
	})

	it("does not let a closing sheet be used", async () => {
		await show()
		await fireEvent.press(screen.getByText("Open first"))
		await pressBack()
		const layer = screen.getByText("Go to second", { includeHiddenElements: true })
		const blocked: unknown[] = []
		for (let node = layer.parent; node; node = node.parent) blocked.push(node.props.pointerEvents)
		expect(blocked).toContain("none")
	})

	it("goes from one sheet straight to another, with only the new one usable", async () => {
		await show()
		await fireEvent.press(screen.getByText("Open first"))
		await fireEvent.press(screen.getByText("Go to second"))
		expect(screen.getByText("Second body")).toBeOnTheScreen()
		// the first is hidden from screen readers while it slides away, then gone
		expect(screen.queryByText("First sheet")).toBeNull()
		expect(screen.getByText("First sheet", { includeHiddenElements: true })).toBeOnTheScreen()
		await finishClosing()
		expect(screen.queryByText("First sheet", { includeHiddenElements: true })).toBeNull()
		expect(screen.getByText("Second body")).toBeOnTheScreen()

		// back now closes the second sheet, not one that is already closing
		await pressBack()
		await finishClosing()
		expect(screen.queryByText("Second body", { includeHiddenElements: true })).toBeNull()
	})

	it("keeps the app in one native view whether or not a sheet is open, so the page does not blink", async () => {
		await show()
		const content = () => screen.getByTestId("app-content", { includeHiddenElements: true })
		expect(content().props.collapsable).toBe(false)
		await fireEvent.press(screen.getByText("Open first"))
		expect(content().props.importantForAccessibility).toBe("no-hide-descendants")
		expect(content().props.collapsable).toBe(false)
	})

	it("ignores back while a sheet is locked", async () => {
		await show(true)
		await fireEvent.press(screen.getByText("Open first"))
		await pressBack()
		await finishClosing()
		expect(screen.getByText("First sheet")).toBeOnTheScreen()
	})

	it("stops handling back once every sheet has closed", async () => {
		await show()
		await fireEvent.press(screen.getByText("Open first"))
		expect(backHandlers).toHaveLength(1)
		await pressBack()
		expect(backHandlers).toHaveLength(0)
	})
})
