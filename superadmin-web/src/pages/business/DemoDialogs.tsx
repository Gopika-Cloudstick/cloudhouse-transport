import { useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import type { Business } from "../../api/types"
import { ConvertDemoModal, DemoPeriodModal, ExtendDemoModal } from "../../kit/components/DemoControls"

// Production / Demo dialogs for this console, as POS's DemoDialogs: the shared kit dialogs, wired to Transport's API.

export const isDemo = (business: Pick<Business, "access_mode">) => business.access_mode === "demo"

/** Runs a request and rethrows the server's own message, which the kit dialogs show next to the field it names. */
async function call<T>(request: Promise<T>): Promise<T> {
	try {
		return await request
	} catch (failure) {
		throw new Error(errorMessage(failure))
	}
}

/** What a demo change can alter on screen: the lists, the business, the frame's counts and the audit log. */
function useRefresh() {
	const queryClient = useQueryClient()
	return (id?: number) => {
		for (const key of [["businesses"], ["dashboard"], ["audit"], ...(id ? [["business", id]] : [])]) queryClient.invalidateQueries({ queryKey: key })
	}
}

/** "Demo period": the default days of a new demo. */
export function DemoPeriodDialog({ onClose }: { onClose: () => void }) {
	const refresh = useRefresh()
	return (
		<DemoPeriodModal
			load={async () => ({ defaultDays: (await call(platformApi.demoSettings())).default_days })}
			save={async (days, reason) => {
				await call(platformApi.saveDemoSettings(days, reason))
				refresh()
			}}
			onClose={onClose}
		/>
	)
}

export function ExtendDemoDialog({ business, onClose }: { business: Business; onClose: () => void }) {
	const refresh = useRefresh()
	return (
		<ExtendDemoModal
			name={business.name}
			expiresAt={business.demo_expires_at}
			save={(days, reason) => call(platformApi.extendDemo(business.id, days, reason))}
			onClose={onClose}
			onDone={() => refresh(business.id)}
		/>
	)
}

export function ConvertDemoDialog({ business, onClose, onConverted }: { business: Business; onClose: () => void; onConverted?: () => void }) {
	const refresh = useRefresh()
	return (
		<ConvertDemoModal
			code={business.code}
			name={business.name}
			save={(v) => call(platformApi.convertDemo(business.id, v))}
			onClose={onClose}
			onDone={() => {
				refresh(business.id)
				onConverted?.()
			}}
		/>
	)
}
