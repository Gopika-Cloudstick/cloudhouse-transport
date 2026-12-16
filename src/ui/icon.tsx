import Svg, { Path } from "react-native-svg"

// Line icons on a 24 x 24 grid: from the approved screens, plus matching ones for screens that were not drawn.
const PATHS = {
	eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
	eyeOff: "M4 4l16 16M9.9 5.2A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3 3.8M6.4 6.6A16.5 16.5 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 4.6-1.1M10 10a3 3 0 0 0 4.1 4.2",
	clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
	alert: "M12 8v5M12 16.5v.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
	plus: "M12 5v14M5 12h14",
	search: "M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0zM20 20l-3.5-3.5",
	back: "M15 5l-7 7 7 7",
	right: "M9 5l7 7-7 7",
	down: "M6 9l6 6 6-6",
	more: "M5 12h.01M12 12h.01M19 12h.01",
	share: "M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5",
	download: "M12 3v12M7 10l5 5 5-5M5 16v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3",
	document: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5",
	invoices: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6",
	close: "M6 6l12 12M18 6L6 18",
	lock: "M7 11h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM8 11V8a4 4 0 0 1 8 0v3",
	filter: "M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M6 15v4",
	dashboard: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z",
	customers: "M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM20 20v-1.5a3.5 3.5 0 0 0-2.5-3.3M15.5 4.2a3.5 3.5 0 0 1 0 6.6",
	expenses: "M4 7a2 2 0 0 1 2-2h12v4M4 7v10a2 2 0 0 0 2 2h14V9H6a2 2 0 0 1-2-2zM16 14h2",
	truck: "M3 6h11v10H3zM14 9h4l3 3.5V16h-7M5.7 18a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 1 0-3.6 0M15.7 18a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 1 0-3.6 0",
	fuel: "M5 20V6a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v14M5 20h9M14 10h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V9l-3-3M7 8h5",
	tool: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z",
	home: "M4 11l8-7 8 7M6 10v10h12V10M10 20v-5h4v5",
	wheel: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM12 3v5M12 16v5M3.5 9.5l4.5 1.5M16 13l4.5 1.5",
	receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
	calendar: "M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4",
	check: "M5 12.5l4.5 4.5L19 7.5",
	edit: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
	trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5",
	phone: "M6 3h3l2 5-2.5 1.5a12 12 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z",
	mail: "M4 6h16v12H4zM4 7l8 6 8-6",
	print: "M7 9V4h10v5M7 17H4v-7h16v7h-3M7 14h10v6H7z",
	camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
	image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01",
	copy: "M9 9h11v11H9zM5 15H4V4h11v1",
	building: "M4 21V5l8-2v18M12 8h8v13M2 21h20M7 8h2M7 12h2M7 16h2M15 12h2M15 16h2",
	bank: "M3 10l9-6 9 6zM5 10v8M10 10v8M14 10v8M19 10v8M3 20h18",
	tag: "M4 4h8l8 8-8 8-8-8zM8 8h.01",
	key: "M11 14a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM10 11l9-8M15 6.5l3 3",
	signOut: "M14 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h8M10 12h11M17 8l4 4-4 4",
	hash: "M9 4L7 20M17 4l-2 16M4 9h16M3.5 15h16",
	offline: "M4 4l16 16M8.5 8.2A6 6 0 0 0 6 11a4 4 0 0 0 1 8h10.5M11 6.2A6 6 0 0 1 18 11a4 4 0 0 1 2.8 6",
	refresh: "M20 11a8 8 0 0 0-14.5-3.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14.5 3.5L20 15M20 20v-5h-5",
	ban: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM5.7 5.7l12.6 12.6",
	user: "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
	swap: "M7 4v16M4 7l3-3 3 3M17 20V4M14 17l3 3 3-3",
	cash: "M3 7h18v10H3zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
	upi: "M7 3h10v18H7zM11 18h2",
	card: "M3 6h18v12H3zM3 10h18",
	paperclip: "M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7L9.2 17.2a1.7 1.7 0 0 1-2.4-2.4L14.5 7",
	trendUp: "M7 17L17 7M9 7h8v8",
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 20, color, strokeWidth = 1.9 }: { name: IconName; size?: number; color: string; strokeWidth?: number }) {
	return (
		<Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={name === "more" ? 3.6 : strokeWidth} strokeLinecap="round" strokeLinejoin="round">
			<Path d={PATHS[name]} />
		</Svg>
	)
}
