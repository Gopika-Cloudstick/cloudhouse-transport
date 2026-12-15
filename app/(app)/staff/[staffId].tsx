import { useLocalSearchParams } from "expo-router"

import { StaffEditScreen } from "@/features/staff/staff-form-screen"

export default function StaffEditRoute() {
	const { staffId } = useLocalSearchParams<{ staffId: string }>()
	return <StaffEditScreen staffId={Number(staffId)} />
}
