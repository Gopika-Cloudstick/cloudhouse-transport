import { createContext, useContext } from "react"
import type { ReactNode } from "react"

/**
 * The tab pages' headers live in the tab shell, not inside the pages, so the header stays put while the page bodies slide and the
 * headers cross-fade. A `Screen` inside a tab page hands its `header` to the shell through this context.
 */
export interface TabPageHost {
	publish: (header: ReactNode) => void
	/** The page's vertical scroll offset, so the shell can fade in the shadow under the header only while content is scrolled up. */
	scroll: (offset: number) => void
}

export const TabPageContext = createContext<TabPageHost | null>(null)

export function useTabPage(): TabPageHost | null {
	return useContext(TabPageContext)
}

/** A scrolling view reports its offset here; the nearest `Screen` turns it into the fade under its header. */
export const ScrollContext = createContext<(offset: number) => void>(() => undefined)

export function useScrollReport(): (offset: number) => void {
	return useContext(ScrollContext)
}

/** How far the content has to scroll before the fade under the header is fully shown. */
export const FADE_DISTANCE = 6
/** How strong the fade is for a scroll offset: 0 at rest, rising in a straight line to 1 at FADE_DISTANCE, then held. */
export function fadeStrength(offset: number): number {
	"worklet"
	return Math.min(Math.max(offset / FADE_DISTANCE, 0), 1)
}

/** Holds each page's current header. Only the header layers listen, so a header that changes does not re-render its page. */
export function createHeaderStore() {
	const nodes = new Map<string, ReactNode>()
	const listeners = new Set<() => void>()
	let version = 0
	return {
		set(key: string, node: ReactNode) {
			if (nodes.get(key) === node) return
			nodes.set(key, node)
			version += 1
			listeners.forEach((listener) => listener())
		},
		get: (key: string) => nodes.get(key) ?? null,
		subscribe(listener: () => void) {
			listeners.add(listener)
			return () => void listeners.delete(listener)
		},
		version: () => version,
	}
}

export type HeaderStore = ReturnType<typeof createHeaderStore>
