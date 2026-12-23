import "@testing-library/jest-dom/vitest"
import { afterEach } from "vitest"
import { cleanup } from "@testing-library/react"

afterEach(() => {
	cleanup()
	sessionStorage.clear()
})

// jsdom draws nothing, so it has no scrollIntoView; the kit's wizard scrolls its message into view.
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {}
