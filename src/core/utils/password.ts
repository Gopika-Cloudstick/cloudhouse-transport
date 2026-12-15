// Same rules as common.PasswordError in backend/common/password.go.
export const PASSWORD_MIN = 8
const PASSWORD_MAX_BYTES = 72

/** "" when the new password is acceptable, otherwise the first problem. */
export function passwordRuleError(password: string, email = ""): string {
	if (password === "") return "Password is required"
	if ([...password].length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters`
	if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return "Password is too long (up to 72 characters)"
	if (!/\p{L}/u.test(password) || !/\p{N}/u.test(password)) return "Password must contain at least one letter and one number"
	if (email && password.trim().toLowerCase() === email.trim().toLowerCase()) return "Password cannot be the same as the email address"
	return ""
}

export function confirmPasswordError(password: string, confirm: string): string {
	if (confirm === "") return "Please confirm the password"
	return password === confirm ? "" : "The two passwords do not match"
}
