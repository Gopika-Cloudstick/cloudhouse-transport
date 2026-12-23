import Constants from "expo-constants"
import { useState } from "react"
import { Platform } from "react-native"

import { API_URL, APP_VARIANT, apiUrlProblem } from "@/core/http/config"
import { authService } from "@/core/services/authService"
import { devtoolsService } from "@/core/services/devtoolsService"
import { getErrorMessage } from "@/core/utils/error"
import { leave } from "@/hooks/use-form-save"
import { useAppSelector } from "@/store/store"
import { colors } from "@/theme/theme"
import { Button } from "@/ui/controls"
import { TextField } from "@/ui/fields"
import { Card, DetailRow, FormPage, Notice, SectionHeader } from "@/ui/layout"
import { Txt } from "@/ui/text"

const PIN_PATTERN = /^\d{6}$/

type Check = { state: "idle" } | { state: "running" } | { state: "ok"; ms: number } | { state: "failed"; message: string }

/**
 * Developer tools, behind the DevTools PIN set in the CloudHouse console (as the POS app asks for it before its
 * DevTools open). It shows how this copy of the app is set up and checks the connection to the server. The PIN is
 * asked for every time the screen opens and is never saved on the phone.
 */
export function DeveloperScreen() {
	const [unlocked, setUnlocked] = useState(false)
	return unlocked ? <Diagnostics /> : <PinStep onUnlocked={() => setUnlocked(true)} />
}

function PinStep({ onUnlocked }: { onUnlocked: () => void }) {
	const [pin, setPin] = useState("")
	const [error, setError] = useState("")
	const [checking, setChecking] = useState(false)

	const submit = async () => {
		if (!PIN_PATTERN.test(pin)) {
			setError("Enter the 6-digit PIN")
			return
		}
		setChecking(true)
		setError("")
		try {
			if (await devtoolsService.verifyPin(pin)) onUnlocked()
			else setError("Incorrect PIN")
		} catch (failure) {
			setError(getErrorMessage(failure))
			setPin("")
		} finally {
			setChecking(false)
		}
	}

	return (
		<FormPage title="Developer tools" onBack={leave} footer={<Button label={checking ? "Checking…" : "Unlock"} busy={checking} disabled={pin.length !== 6} onPress={() => void submit()} style={{ flex: 1 }} />}>
			<Txt v="muted">Enter the DevTools PIN from your CloudHouse administrator.</Txt>
			<TextField
				label="DevTools PIN"
				value={pin}
				error={error || undefined}
				editable={!checking}
				keyboardType="number-pad"
				maxLength={6}
				secureTextEntry
				autoFocus
				onChangeText={(value) => {
					setPin(value.replace(/\D/g, ""))
					setError("")
				}}
				onSubmitEditing={() => void submit()}
			/>
		</FormPage>
	)
}

function Diagnostics() {
	const user = useAppSelector((state) => state.auth.user)
	const [check, setCheck] = useState<Check>({ state: "idle" })
	const addressProblem = apiUrlProblem()

	const runCheck = async () => {
		if (!user) return
		setCheck({ state: "running" })
		const started = Date.now()
		try {
			await authService.session(user.id)
			setCheck({ state: "ok", ms: Date.now() - started })
		} catch (failure) {
			setCheck({ state: "failed", message: getErrorMessage(failure) })
		}
	}

	return (
		<FormPage
			title="Developer tools"
			onBack={leave}
			footer={<Button label={check.state === "running" ? "Checking…" : "Check server connection"} busy={check.state === "running"} disabled={!user} onPress={() => void runCheck()} style={{ flex: 1 }} />}
		>
			{addressProblem ? <Notice tone="danger" text={addressProblem} /> : null}
			{check.state === "ok" ? <Notice tone="success" icon="check" text={`The server answered in ${check.ms} ms and this session is valid.`} /> : null}
			{check.state === "failed" ? <Notice tone="danger" text={check.message} /> : null}

			<SectionHeader title="App" />
			<Card>
				<DetailRow label="Version" value={Constants.expoConfig?.version ?? "1.0.0"} />
				<DetailRow label="Build" value={APP_VARIANT} />
				<DetailRow label="Phone" value={`${Platform.OS} ${String(Platform.Version)}`} />
				<DetailRow label="Server address" value={API_URL || "Not set"} color={API_URL ? undefined : colors.danger} />
			</Card>

			{user ? (
				<>
					<SectionHeader title="Session" />
					<Card>
						<DetailRow label="Business" value={user.business ? `${user.business.name} (${user.business.code})` : "—"} />
						<DetailRow label="Business ID" value={user.business ? String(user.business.id) : "—"} />
						<DetailRow label="Account ID" value={String(user.id)} />
						<DetailRow label="Role" value={user.role} />
						<DetailRow label="Support session" value={user.impersonation ? "Yes" : "No"} />
						<DetailRow label="Modules" value={user.modules?.length ? user.modules.join(", ") : "—"} />
					</Card>
				</>
			) : null}
		</FormPage>
	)
}
