import { userCan } from "@/core/permissions"
import type { Permission } from "@/core/permissions"
import { useAppSelector } from "@/store/store"

export function useUserId(): number {
	return useAppSelector((state) => state.auth.user?.id ?? 0)
}

export function usePermission(permission: Permission): boolean {
	return useAppSelector((state) => userCan(state.auth.user, permission))
}
