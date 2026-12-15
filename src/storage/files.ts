import { Directory, File, Paths } from "expo-file-system"

// Invoice PDFs and downloaded attachments live in one temporary folder that is emptied at sign-out and on every start.

function temporaryFolder(): Directory {
	return new Directory(Paths.cache, "cloudhouse")
}

/** A fresh location for `name`. Each file gets its own folder, so the name shown when sharing is never altered. */
export function temporaryFile(name: string): File {
	const folder = new Directory(temporaryFolder(), String(Date.now()) + Math.round(Math.random() * 1e6))
	folder.create({ intermediates: true, idempotent: true })
	const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").trim() || "file"
	return new File(folder, safe)
}

export function clearTemporaryFiles(): void {
	try {
		const folder = temporaryFolder()
		if (folder.exists) folder.delete()
	} catch {
		// in use by another app: it is removed the next time
	}
}
