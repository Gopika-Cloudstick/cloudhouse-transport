import { createSlice } from "@reduxjs/toolkit"
import type { PayloadAction } from "@reduxjs/toolkit"

import { signedOut } from "./auth-slice"

/** Search text and filters of each list, remembered until sign-out or until the app closes (never saved to the phone). */
const filtersSlice = createSlice({
	name: "filters",
	initialState: {} as Record<string, string>,
	reducers: {
		filterSet(state, action: PayloadAction<{ key: string; value: string }>) {
			state[action.payload.key] = action.payload.value
		},
	},
	extraReducers: (builder) => {
		builder.addCase(signedOut, () => ({}))
	},
})

export const { filterSet } = filtersSlice.actions
export default filtersSlice.reducer
