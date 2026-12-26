// The same rules the backend applies (backend/controllers/provision.go, config/regex.go), checked before sending.
export const EMAIL = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/
export const PHONE = /^\d{10}$/
export const CODE = /^[a-z0-9][a-z0-9-]{1,39}$/
export const COUNTRY = /^[A-Z]{2}$/
export const PREFIX = /^[A-Z0-9]{0,10}$/

export function slugify(name: string): string {
	return name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40)
		.replace(/-+$/g, "")
}

export function timezones(): string[] {
	const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
	const zones = intl.supportedValuesOf?.("timeZone") ?? []
	const common = ["Asia/Dubai", "Asia/Riyadh", "Asia/Qatar", "Asia/Kolkata", "Europe/London", "Europe/Berlin", "America/New_York", "UTC"]
	return Array.from(new Set([...common, ...zones]))
}

export function passwordProblem(password: string, email: string, min = 12): string {
	if (password.length < min) return `Password must be at least ${min} characters`
	if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Password must contain at least one letter and one number"
	if (password.trim().toLowerCase() === email.trim().toLowerCase()) return "Password cannot be the same as the email address"
	return ""
}
