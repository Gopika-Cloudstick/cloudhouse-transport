import { router } from "expo-router"
import { useState } from "react"
import { StyleSheet, View } from "react-native"

import { PERMISSIONS } from "@/core/permissions"
import { staffService } from "@/core/services/staffService"
import type { Staff } from "@/core/types/staff-types"
import { confirmAction } from "@/core/utils/confirm"
import { getErrorMessage } from "@/core/utils/error"
import { formatDate } from "@/core/utils/format"
import { showToast } from "@/core/utils/toast"
import { NoAccess } from "@/features/settings/no-access"
import { useRefreshOnFocus, useStaff } from "@/hooks/queries"
import { refreshAfter } from "@/hooks/query-client"
import { usePermission, useUserId } from "@/hooks/use-session"
import { Avatar, Chips, IconButton, Pill, SwitchRow } from "@/ui/controls"
import { BackHeader, Card, QueryGate, Screen, ScrollPage, StaleNotice, StateMessage } from "@/ui/layout"
import { ActionSheet } from "@/ui/sheet"
import { Txt } from "@/ui/text"
import { ResetPasswordSheet } from "./reset-password-sheet"

type Filter = "all" | "active" | "inactive"

/** Why this account cannot be switched off here, or "" when it can. The admin is listed but only staff are managed here. */
function lockedReason(member: Staff, userId: number): string {
	if (member.role === "admin") return "The admin account cannot be deactivated"
	return member.id === userId ? "You cannot deactivate your own account" : ""
}

export function StaffListScreen() {
	const allowed = usePermission(PERMISSIONS.staffManage)
	return allowed ? <StaffList /> : <NoAccess title="Staff" />
}

function StaffList() {
	const userId = useUserId()
	const query = useStaff()
	useRefreshOnFocus(query)
	const [filter, setFilter] = useState<Filter>("all")
	const [menuFor, setMenuFor] = useState<Staff | null>(null)
	const [resetting, setResetting] = useState<Staff | null>(null)
	const [busyId, setBusyId] = useState(0)

	const staff = query.data ?? []
	const activeCount = staff.filter((member) => member.is_active).length
	const shown = filter === "all" ? staff : staff.filter((member) => member.is_active === (filter === "active"))
	const add = () => router.push("/staff/new")

	const run = async (member: Staff, action: () => Promise<unknown>, message: string) => {
		if (busyId) return
		setBusyId(member.id)
		try {
			await action()
			showToast(message)
		} catch (error) {
			showToast(getErrorMessage(error), "error")
		}
		// also after a failure: without an answer the change may still have been made
		await refreshAfter("staff")
		setBusyId(0)
	}

	const changeActive = async (member: Staff, isActive: boolean) => {
		const message = isActive ? `Reactivate ${member.name}? They will be able to sign in again with their password.` : `Deactivate ${member.name}? They are signed out at once and cannot sign in until reactivated.`
		if (!(await confirmAction({ title: isActive ? "Reactivate staff member" : "Deactivate staff member", message, confirmLabel: isActive ? "Reactivate" : "Deactivate", danger: !isActive }))) return
		const { name, email, phone, address, city, postal_code, state, country } = member
		await run(member, () => staffService.update(userId, member.id, { name, email, phone, address, city, postal_code, state, country, is_active: isActive }), `${member.name} ${isActive ? "reactivated" : "deactivated"}`)
	}

	const remove = async (member: Staff) => {
		if (!(await confirmAction({ title: "Delete staff member", message: `Delete ${member.name}? This cannot be undone. Staff who have recorded expenses or attached files to them cannot be deleted; deactivate them instead.`, confirmLabel: "Delete", danger: true }))) return
		await run(member, () => staffService.remove(userId, member.id), `${member.name} deleted`)
	}

	const renderMember = (member: Staff) => {
		const locked = lockedReason(member, userId)
		const place = [member.city, member.state, member.country].filter(Boolean).join(", ")
		return (
			<Card key={member.id} style={{ gap: 12 }}>
				<View style={styles.head}>
					<Avatar name={member.name} />
					<View style={{ flex: 1 }}>
						<View style={styles.name}>
							<Txt v="name" style={{ flexShrink: 1 }}>
								{member.name}
							</Txt>
							{member.role === "admin" ? <Pill label="Admin" tone="accent" /> : null}
						</View>
						<Txt v="caption">Added {formatDate(member.created_at)}</Txt>
					</View>
					{member.role !== "admin" ? <IconButton kind="plain" icon="more" label={`Actions for ${member.name}`} disabled={busyId !== 0} onPress={() => setMenuFor(member)} /> : null}
				</View>
				<View style={{ gap: 2 }}>
					<Txt selectable>{member.email}</Txt>
					<Txt v="muted" selectable>
						{[member.phone, place].filter(Boolean).join(" · ") || "No phone or location"}
					</Txt>
				</View>
				<SwitchRow label={member.is_active ? "Active" : "Inactive"} note={locked || (member.is_active ? "Can sign in" : "Cannot sign in")} value={member.is_active} disabled={locked !== "" || busyId !== 0} onChange={(value) => void changeActive(member, value)} />
			</Card>
		)
	}

	return (
		<Screen header={<BackHeader title="Staff" right={<IconButton icon="plus" label="Add staff" onPress={add} />} />}>
			<ScrollPage refresh={query.refetch}>
				<Txt v="muted">A password is generated for each person when they are added; they sign in with their email and that password and can do everything in the app, the same as the admin. If a password is lost, use Reset password to set a new one.</Txt>
				<StaleNotice query={query} />
				<QueryGate query={query}>
					{() =>
						staff.length === 0 ? (
							<StateMessage icon="customers" text="No staff added yet. Tap “Add staff” to add the first one." action="Add staff" onAction={add} />
						) : (
							<>
								<Chips
									label="Filter staff"
									value={filter}
									onChange={setFilter}
									options={[
										{ value: "all", label: `All (${staff.length})` },
										{ value: "active", label: `Active (${activeCount})` },
										{ value: "inactive", label: `Inactive (${staff.length - activeCount})` },
									]}
								/>
								{shown.length === 0 ? <StateMessage icon="customers" text={`No ${filter} staff.`} /> : shown.map(renderMember)}
							</>
						)
					}
				</QueryGate>
			</ScrollPage>
			{menuFor ? (
				<ActionSheet
					title={menuFor.name}
					onClose={() => setMenuFor(null)}
					actions={[
						{ label: "Edit", icon: "edit", onPress: () => router.push(`/staff/${menuFor.id}`) },
						menuFor.id !== userId && { label: "Reset password", icon: "key", onPress: () => setResetting(menuFor) },
						menuFor.id !== userId && { label: "Delete", icon: "trash", danger: true, onPress: () => void remove(menuFor) },
					]}
				/>
			) : null}
			{resetting ? <ResetPasswordSheet member={resetting} onClose={() => setResetting(null)} /> : null}
		</Screen>
	)
}

const styles = StyleSheet.create({
	head: { flexDirection: "row", alignItems: "center", gap: 12 },
	name: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
})
