import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../api/platform"
import { setSignedOutHandler } from "../api/client"
import type { Currency, Features, PlatformAdmin } from "../api/types"
import { clearSession, readSession, writeSession } from "./storage"

interface SessionState {
	admin: PlatformAdmin | null
	currencies: Currency[]
	/** Optional parts of the console the API has turned on (the billing pack). */
	features: Features
	ready: boolean
	signIn: (email: string, password: string) => Promise<void>
	signOut: (reason?: string) => void
	replaceToken: (token: string) => void
	notice: string
	clearNotice: () => void
}

const SessionContext = createContext<SessionState | null>(null)

const LIFETIME_SECONDS = 8 * 60 * 60

export function SessionProvider({ children }: { children: ReactNode }) {
	const queryClient = useQueryClient()
	const [admin, setAdmin] = useState<PlatformAdmin | null>(null)
	const [currencies, setCurrencies] = useState<Currency[]>([])
	const [features, setFeatures] = useState<Features>({ billing: false })
	const [ready, setReady] = useState(false)
	const [notice, setNotice] = useState("")

	const signOut = useCallback(
		(reason?: string) => {
			clearSession()
			setAdmin(null)
			queryClient.clear()
			if (reason) setNotice(reason)
		},
		[queryClient],
	)

	useEffect(() => {
		setSignedOutHandler(() => signOut("Your session ended. Please sign in again."))
	}, [signOut])

	// restore an open session (same tab) by asking the server who it belongs to
	useEffect(() => {
		if (!readSession()) {
			setReady(true)
			return
		}
		platformApi
			.session()
			.then((session) => {
				setAdmin(session.admin)
				setCurrencies(session.currencies)
				setFeatures(session.features ?? { billing: false })
			})
			.catch(() => clearSession())
			.finally(() => setReady(true))
	}, [])

	// end the session in the browser when the token expires, even if no request is made
	useEffect(() => {
		const session = readSession()
		if (!admin || !session) return
		const timer = window.setTimeout(() => signOut("Your session expired. Please sign in again."), session.expiresAt - Date.now())
		return () => window.clearTimeout(timer)
	}, [admin, signOut])

	const signIn = useCallback(async (email: string, password: string) => {
		const result = await platformApi.login(email, password)
		writeSession(result.token, result.expires_in || LIFETIME_SECONDS)
		const session = await platformApi.session()
		setCurrencies(session.currencies)
		setFeatures(session.features ?? { billing: false })
		setAdmin(result.admin)
		setNotice("")
	}, [])

	const replaceToken = useCallback((token: string) => {
		writeSession(token, LIFETIME_SECONDS)
	}, [])

	const value = useMemo(
		() => ({ admin, currencies, features, ready, signIn, signOut, replaceToken, notice, clearNotice: () => setNotice("") }),
		[admin, currencies, features, ready, signIn, signOut, replaceToken, notice],
	)
	return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionState {
	const value = useContext(SessionContext)
	if (!value) throw new Error("useSession must be used inside SessionProvider")
	return value
}
