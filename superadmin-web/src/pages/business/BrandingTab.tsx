// The logo checks of the wizard's Branding step. A business's logo and look are changed in the wizard's Branding step
// (the kit's BrandingStep, as in POS); its Overview row "Brand colours" opens it.

export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"]
export const LOGO_MAX_BYTES = 1024 * 1024

/** Checks a chosen logo file before upload (the server checks again from the file contents). */
export function logoProblem(file: File): string {
	if (!LOGO_TYPES.includes(file.type)) return "Use a PNG, JPEG or WEBP image"
	if (file.size > LOGO_MAX_BYTES) return "The logo can be up to 1 MB"
	if (file.size === 0) return "The file is empty"
	return ""
}
