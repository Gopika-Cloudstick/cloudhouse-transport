export const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/
export const PHONE_DIGITS = 10

export type FormErrors<K extends string = string> = Partial<Record<K, string>>

/** "Full name is required" when the value is blank. */
export function requiredError(value: string, label: string): string {
	return value.trim() === "" ? `${label} is required` : ""
}

/** Blank is allowed unless `required` is set; anything else must be a valid email address. */
export function emailError(value: string, required = false): string {
	const email = value.trim()
	if (email === "") return required ? "Email is required" : ""
	return EMAIL_REGEX.test(email) ? "" : "Enter a valid email address, e.g. name@example.com"
}

/** Blank is allowed unless `required` is set; anything else must be exactly 10 digits. */
export function phoneError(value: string, required = false): string {
	if (value === "") return required ? "Phone number is required" : ""
	if (!/^\d+$/.test(value)) return "Phone number can only contain digits"
	return value.length === PHONE_DIGITS ? "" : `Phone number must be exactly ${PHONE_DIGITS} digits`
}

/** Keeps digits only and caps the length, so letters and extra digits can never be typed or pasted. */
export function sanitizePhone(value: string): string {
	return value.replace(/\D/g, "").slice(0, PHONE_DIGITS)
}

/** Drops the empty entries so `Object.keys(result).length` tells whether anything failed. */
export function collectErrors<K extends string>(checks: Record<K, string>): FormErrors<K> {
	const errors: FormErrors<K> = {}
	for (const key of Object.keys(checks) as K[]) {
		if (checks[key]) errors[key] = checks[key]
	}
	return errors
}
