import { useQuery } from "@tanstack/react-query"
import { View } from "react-native"

import { PERMISSIONS } from "@/core/permissions"
import { authService } from "@/core/services/authService"
import type { SupportSessionRecord } from "@/core/types/auth-types"
import { formatDateTime } from "@/core/utils/format"
import { usePermission, useUserId } from "@/hooks/use-session"
import { Pill } from "@/ui/controls"
import { BackHeader, Card, QueryGate, Screen, ScrollPage, StateMessage } from "@/ui/layout"
import { Txt } from "@/ui/text"
import { NoAccess } from "./no-access"

const TITLE = "Support access"

const ENDED_BY: Record<string, string> = {
	platform: "Ended by CloudHouse",
	business_user: "Ended in the app",
	expired: "Time ran out",
	admin_inactive: "Ended by CloudHouse",
	admin_password_changed: "Ended by CloudHouse",
	business_unavailable: "Business suspended or closed",
	member_unavailable: "Member no longer available",
	replaced: "Code replaced before use",
}

/** How a support session ended, in words; "" while it is still open. */
export function supportOutcome(session: Pick<SupportSessionRecord, "state" | "ended_by">): string {
	if (session.state !== "ended") return ""
	// ran out of time and not closed yet: the server has no reason recorded until the clean-up runs
	if (!session.ended_by) return ENDED_BY.expired
	return ENDED_BY[session.ended_by] ?? "Ended"
}

function SessionCard({ session }: { session: SupportSessionRecord }) {
	const outcome = supportOutcome(session)
	return (
		<Card>
			<View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
				<Txt v="strong" style={{ flex: 1 }}>
					{session.admin_name || session.admin_email}
				</Txt>
				<Pill label={session.state === "active" ? "Active now" : "Ended"} tone={session.state === "active" ? "danger" : "muted"} />
			</View>
			<Txt v="caption" style={{ marginTop: 2 }}>
				CloudHouse support · signed in as {session.target_name} · {session.mode === "write" ? "changes allowed" : "read-only"}
			</Txt>
			{session.reason ? <Txt style={{ marginTop: 8 }}>{session.reason}</Txt> : null}
			{session.write_reason ? <Txt v="caption">Changes: {session.write_reason}</Txt> : null}
			<Txt v="caption" style={{ marginTop: 8 }}>
				{formatDateTime(session.started_at ?? "")}
				{session.ended_at
					? ` – ${formatDateTime(session.ended_at)}`
					: session.expires_at
						? ` · ${session.state === "ended" ? "ended" : "ends"} ${formatDateTime(session.expires_at)}`
						: ""}
				{outcome ? ` · ${outcome}` : ""}
			</Txt>
		</Card>
	)
}

/** Every time CloudHouse support signed in to this business, with the reason. For the business's staff. */
export function SupportAccessScreen() {
	const allowed = usePermission(PERMISSIONS.settingsManage)
	const userId = useUserId()
	const query = useQuery({ queryKey: ["support-sessions", userId], queryFn: () => authService.supportSessions(userId), enabled: allowed })
	if (!allowed) return <NoAccess title={TITLE} />
	return (
		<Screen header={<BackHeader title={TITLE} />}>
			<QueryGate query={query}>
				{() => (
					<ScrollPage refresh={() => query.refetch()}>
						<Txt v="muted">CloudHouse support can sign in as one of your team to help, read-only unless a reason for changes is given, for at most an hour. Every visit is listed here.</Txt>
						{query.data && query.data.data.length > 0 ? (
							query.data.data.map((session) => <SessionCard key={session.id} session={session} />)
						) : (
							<StateMessage icon="lock" text="CloudHouse support has not signed in to your business." />
						)}
					</ScrollPage>
				)}
			</QueryGate>
		</Screen>
	)
}
