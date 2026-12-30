import { createElement, useEffect, useState } from "react"
import { Platform } from "react-native"

// A common phone's screen, so the app lays out in the frame exactly as on a handset.
const SCREEN = { width: 390, height: 844 }
const BEZEL = 14
/** The phone's own status bar above the app, and the home indicator below it (the app's background colour). */
const STATUS = 50
const HOME = 22
const GROUND = "#F5F5F9"
const FRAME = { width: SCREEN.width + BEZEL * 2, height: SCREEN.height + BEZEL * 2 }
/** Narrower than this is a real phone browser: the app fills the window instead of sitting in a frame. */
const MIN_WIDTH = 600

const timeNow = () => new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: false })

/** Whether this page is the app opened on its own in a desktop browser (the console's "Login as" tab), not inside the frame. */
export function wantsPhoneFrame(): boolean {
	if (Platform.OS !== "web" || typeof window === "undefined") return false
	return window.self === window.top && window.innerWidth >= MIN_WIDTH
}

/**
 * The app shown as a phone on a desktop page: it runs in an iframe of its own address, so it gets a true phone-sized
 * screen. The address (with the support code) goes to the frame untouched; this page never reads the code, only clears it.
 */
export function PhoneFrame() {
	const [scale, setScale] = useState(1)
	const [clock, setClock] = useState(timeNow)
	// kept from the first render, so the frame is not reloaded when the address bar is cleared below
	const [address] = useState(() => window.location.href)
	useEffect(() => {
		const fit = () => setScale(Math.min(1, (window.innerHeight - 20) / FRAME.height, (window.innerWidth - 20) / FRAME.width))
		fit()
		window.addEventListener("resize", fit)
		return () => window.removeEventListener("resize", fit)
	}, [])
	useEffect(() => {
		const timer = setInterval(() => setClock(timeNow()), 15000)
		return () => clearInterval(timer)
	}, [])
	useEffect(() => {
		document.title = "CloudHouse Transport"
		document.body.style.margin = "0"
	}, [])

	// The frame has the code once it has loaded; a spent code must not stay in this tab's address bar or history. Not
	// done on mount: the router writes the address back while it starts.
	const clearAddress = () => window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search)

	const stage = {
		position: "fixed" as const,
		inset: 0,
		display: "flex",
		alignItems: "center",
		justifyContent: "center",
		background: "linear-gradient(135deg, #eef2fb 0%, #f6f7fb 50%, #e9edf7 100%)",
		overflow: "hidden",
	}
	const phone = {
		position: "relative" as const,
		width: FRAME.width,
		height: FRAME.height,
		flexShrink: 0,
		boxSizing: "border-box" as const,
		padding: BEZEL,
		borderRadius: 56,
		background: "#0b0b12",
		boxShadow: "0 30px 70px rgba(20,18,58,0.28), 0 0 0 2px #2a2a36 inset",
		transform: `scale(${scale})`,
		transformOrigin: "center center",
	}
	const glass = { position: "relative" as const, width: SCREEN.width, height: SCREEN.height, borderRadius: 42, overflow: "hidden", background: GROUND }
	const frame = { display: "block", width: SCREEN.width, height: SCREEN.height - STATUS - HOME, border: 0, background: GROUND, position: "absolute" as const, top: STATUS, left: 0 }
	const bar = { position: "absolute" as const, top: 0, left: 0, width: SCREEN.width, height: STATUS, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 30px 0 34px", boxSizing: "border-box" as const, fontFamily: "-apple-system, 'Segoe UI', Inter, sans-serif", fontSize: 15, fontWeight: 600, color: "#14123a", zIndex: 1 }
	const home = { position: "absolute" as const, bottom: 0, left: 0, width: SCREEN.width, height: HOME, display: "flex", alignItems: "center", justifyContent: "center", background: GROUND }
	const pill = { width: 130, height: 5, borderRadius: 3, background: "#14123a", opacity: 0.85 }
	const icons = createElement(
		"svg",
		{ width: 66, height: 14, viewBox: "0 0 66 14", fill: "#14123a" },
		// signal bars
		createElement("rect", { x: 0, y: 9, width: 3, height: 4, rx: 1 }),
		createElement("rect", { x: 5, y: 6, width: 3, height: 7, rx: 1 }),
		createElement("rect", { x: 10, y: 3, width: 3, height: 10, rx: 1 }),
		createElement("rect", { x: 15, y: 0, width: 3, height: 13, rx: 1 }),
		// wifi
		createElement("path", { d: "M23 5.2a9 9 0 0 1 12 0M25.2 8a6 6 0 0 1 7.6 0", stroke: "#14123a", strokeWidth: 1.8, fill: "none", strokeLinecap: "round" }),
		createElement("circle", { cx: 29, cy: 11, r: 1.6 }),
		// battery
		createElement("rect", { x: 40, y: 1.5, width: 22, height: 11, rx: 3.2, fill: "none", stroke: "#14123a", strokeOpacity: 0.45 }),
		createElement("rect", { x: 42, y: 3.5, width: 18, height: 7, rx: 1.8 }),
		createElement("rect", { x: 63, y: 5, width: 2, height: 4, rx: 1, opacity: 0.45 }),
	)
	const notch = {
		position: "absolute" as const,
		top: BEZEL + 10,
		left: "50%",
		width: 116,
		height: 30,
		marginLeft: -58,
		borderRadius: 18,
		background: "#0b0b12",
		pointerEvents: "none" as const,
		zIndex: 2,
	}
	return createElement(
		"div",
		{ style: stage },
		createElement(
			"div",
			{ style: phone },
			createElement(
				"div",
				{ style: glass },
				createElement("div", { style: bar }, createElement("span", null, clock), icons),
				createElement("iframe", { title: "CloudHouse Transport", src: address, style: frame, allow: "clipboard-write", onLoad: clearAddress }),
				createElement("div", { style: home }, createElement("div", { style: pill })),
			),
			createElement("div", { style: notch }),
		),
	)
}
