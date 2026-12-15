/** A file on the phone, ready to upload. */
export interface LocalFile {
	uri: string
	name: string
	/** MIME type */
	type: string
	size: number
}

/** Same limits as the server (backend/controllers/expense_attachment.go). */
export const MAX_ATTACHMENTS = 5
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024

const ACCEPTED: Record<string, string[]> = {
	"application/pdf": [".pdf"],
	"image/jpeg": [".jpg", ".jpeg"],
	"image/png": [".png"],
	"image/webp": [".webp"],
}

/** For the document picker. */
export const ACCEPTED_TYPES = Object.keys(ACCEPTED)

export function formatFileSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function fileKind(contentTypeOrName: string): "PDF" | "IMG" {
	return /pdf/i.test(contentTypeOrName) ? "PDF" : "IMG"
}

/** Why a picked file cannot be attached, or "" when it can. The server checks the contents again. */
export function attachmentError(file: LocalFile): string {
	const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase()
	const known = file.type in ACCEPTED || (!file.type && Object.values(ACCEPTED).some((list) => list.includes(extension)))
	if (!known) return `${file.name} is not a PDF, JPG, PNG or WEBP file`
	if (file.size === 0) return `${file.name} is empty`
	if (file.size > MAX_ATTACHMENT_BYTES) return `${file.name} is larger than 5 MB`
	return ""
}

/** Adds picked files to the list, keeping to the limits. `problems` says what was left out and why. */
export function addFiles(current: LocalFile[], picked: LocalFile[], savedCount: number): { files: LocalFile[]; problems: string[] } {
	const problems: string[] = []
	const files = [...current]
	for (const file of picked) {
		const message = attachmentError(file)
		if (message) {
			problems.push(message)
			continue
		}
		if (files.some((other) => other.uri === file.uri || (other.name === file.name && other.size === file.size))) continue
		if (savedCount + files.length >= MAX_ATTACHMENTS) {
			problems.push(`You can attach up to ${MAX_ATTACHMENTS} files. ${file.name} was not added`)
			continue
		}
		files.push(file)
	}
	return { files, problems }
}
