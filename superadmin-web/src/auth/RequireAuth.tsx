import type { ReactNode } from "react"
import { Navigate, useLocation } from "react-router-dom"
import { useSession } from "./session"
import { Loading } from "../ui/Feedback"

export function RequireAuth({ children }: { children: ReactNode }) {
	const { admin, ready } = useSession()
	const location = useLocation()
	if (!ready) return <Loading label="Checking your session" />
	if (!admin) return <Navigate to="/login" replace state={{ from: location.pathname }} />
	return <>{children}</>
}
