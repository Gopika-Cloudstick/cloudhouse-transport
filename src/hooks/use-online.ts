import * as Network from "expo-network"
import { useSyncExternalStore } from "react"

// Connected to some network. Not "the internet is reachable": the server may be on the same Wi-Fi.
let online = true
const listeners = new Set<() => void>()

function update(connected: boolean | undefined) {
	const next = connected !== false
	if (next === online) return
	online = next
	listeners.forEach((listener) => listener())
}

Network.getNetworkStateAsync().then((state) => update(state.isConnected), () => undefined)
Network.addNetworkStateListener((state) => update(state.isConnected))

export const isOnline = () => online

export function useOnline(): boolean {
	return useSyncExternalStore(
		(listener) => {
			listeners.add(listener)
			return () => {
				listeners.delete(listener)
			}
		},
		() => online,
	)
}
