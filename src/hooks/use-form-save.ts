import { router, usePreventRemove } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { Keyboard } from "react-native"

import { confirmAction } from "@/core/utils/confirm"
import { getErrorMessage, isNoReply } from "@/core/utils/error"
import { isOnline } from "./use-online"
import { useAppSelector } from "@/store/store"

const OFFLINE = "You are offline. Connect to the internet and save again"
const UNCONFIRMED = "We could not confirm whether this was saved"

/**
 * Saving with one tap at a time. When the request went out and no answer came back, the record may or may not exist:
 * `unconfirmed` is then true and the form must check before it can save again.
 */
export function useSave() {
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState("")
	const [unconfirmed, setUnconfirmed] = useState(false)
	const running = useRef(false)

	/** Runs `work` and resolves to true when it succeeded. `creates` marks saves that must not happen twice. */
	const save = useCallback(async (work: () => Promise<void>, creates = false): Promise<boolean> => {
		if (running.current) return false
		if (!isOnline()) {
			setError(OFFLINE)
			return false
		}
		running.current = true
		Keyboard.dismiss()
		setSaving(true)
		setError("")
		try {
			await work()
			setUnconfirmed(false)
			return true
		} catch (problem) {
			const unsure = creates && isNoReply(problem)
			setUnconfirmed(unsure)
			setError(unsure ? UNCONFIRMED : getErrorMessage(problem))
			return false
		} finally {
			running.current = false
			setSaving(false)
		}
	}, [])

	const reset = useCallback(() => {
		setError("")
		setUnconfirmed(false)
	}, [])

	return { saving, error, unconfirmed, save, reset, setError }
}

/**
 * Asks before a form with changes is left, by any route: the close button, a swipe or the Android back button. Nothing
 * leaves while a save is running. Call `finish` after saving, to leave without the question.
 */
export function useLeaveGuard({ dirty, saving }: { dirty: boolean; saving: boolean }) {
	const [done, setDone] = useState(false)
	const next = useRef<(() => void) | undefined>(undefined)
	const finish = useCallback((go: () => void) => {
		next.current = go
		setDone(true)
	}, [])
	// after signing out there is nothing left to protect
	const signedIn = useAppSelector((state) => state.auth.status === "signedIn")
	usePreventRemove(signedIn && !done && (dirty || saving), () => {
		if (saving) return
		void confirmAction({ title: "Discard changes?", message: "What you typed here has not been saved.", confirmLabel: "Discard", cancelLabel: "Keep editing", danger: true }).then((discard) => {
			if (discard) finish(leave)
		})
	})
	// after usePreventRemove, so the guard is already lifted when the screen goes away
	useEffect(() => {
		if (done) next.current?.()
	}, [done])
	return { finish, leave }
}

export function leave(): void {
	if (router.canGoBack()) router.back()
	else router.replace("/")
}
