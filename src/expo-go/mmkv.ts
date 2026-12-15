// Stand-in for react-native-mmkv in Expo Go: keeps values in memory only, so nothing is readable offline after a restart.
type Value = string | boolean

const stores = new Map<string, Map<string, Value>>()

export function createMMKV({ id }: { id: string }) {
	// "launched" stays set: otherwise every start would count as a new installation and sign the user out
	const data = stores.get(id) ?? new Map<string, Value>([["launched", true]])
	stores.set(id, data)
	return {
		getString: (key: string) => data.get(key) as string | undefined,
		getBoolean: (key: string) => data.get(key) as boolean | undefined,
		set: (key: string, value: Value) => void data.set(key, value),
		remove: (key: string) => data.delete(key),
		clearAll: () => data.clear(),
	}
}
