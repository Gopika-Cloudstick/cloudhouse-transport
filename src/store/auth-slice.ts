import { createSlice } from "@reduxjs/toolkit"
import type { PayloadAction } from "@reduxjs/toolkit"

import type { AuthUser } from "@/core/types/auth-types"

export interface AuthState {
	status: "starting" | "signedOut" | "signedIn"
	user: AuthUser | null
	/** The session ended while the app was in use: sign-in covers the app, and open forms stay behind it. */
	locked: boolean
}

const initialState: AuthState = { status: "starting", user: null, locked: false }

const authSlice = createSlice({
	name: "auth",
	initialState,
	reducers: {
		signedIn(state, action: PayloadAction<AuthUser>) {
			state.status = "signedIn"
			state.user = action.payload
			state.locked = false
		},
		userUpdated(state, action: PayloadAction<AuthUser>) {
			// ignore an answer that arrives after signing out or switching account
			if (state.user?.id === action.payload.id) state.user = action.payload
		},
		sessionExpired(state) {
			if (state.status === "signedIn") state.locked = true
		},
		signedOut() {
			return { ...initialState, status: "signedOut" as const }
		},
	},
})

export const { signedIn, userUpdated, sessionExpired, signedOut } = authSlice.actions
export default authSlice.reducer
