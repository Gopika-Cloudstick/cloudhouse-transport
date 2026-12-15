import * as DocumentPicker from "expo-document-picker"
import { Directory, File } from "expo-file-system"
import { ImageManipulator, SaveFormat } from "expo-image-manipulator"
import * as ImagePicker from "expo-image-picker"
import * as IntentLauncher from "expo-intent-launcher"
import * as Sharing from "expo-sharing"
import { Linking, Platform } from "react-native"

import { API_URL } from "@/core/http/config"
import { tokenHolder } from "@/core/http/token"
import { expenseService } from "@/core/services/expenseService"
import type { ExpenseAttachment } from "@/core/types/expense-types"
import { ACCEPTED_TYPES, fileKind } from "@/core/utils/attachments"
import type { LocalFile } from "@/core/utils/attachments"
import { confirmAction } from "@/core/utils/confirm"
import { NO_CONNECTION } from "@/core/utils/error"
import { todayInput } from "@/core/utils/format"
import { temporaryFile } from "@/storage/files"

const FLAG_GRANT_READ_URI_PERMISSION = 1
/** Photos are made this size at most: receipts stay readable and fit well under the 5 MB limit. */
const MAX_PHOTO_SIDE = 2400

// ---- choosing files -----------------------------------------------------------------------------------------------

/** Phone photos are often HEIC or very large, and the server accepts neither: every photo becomes a JPEG. */
async function toJpeg(uri: string, name: string): Promise<LocalFile> {
	const image = await ImageManipulator.manipulate(uri, { maxWidth: MAX_PHOTO_SIDE, maxHeight: MAX_PHOTO_SIDE }).renderAsync()
	const saved = await image.saveAsync({ compress: 0.82, format: SaveFormat.JPEG })
	return { uri: saved.uri, name: name.replace(/\.[^.]*$/, "") + ".jpg", type: "image/jpeg", size: new File(saved.uri).size ?? 0 }
}

async function photos(result: ImagePicker.ImagePickerResult, baseName: string): Promise<LocalFile[]> {
	const files: LocalFile[] = []
	for (const [index, asset] of (result.assets ?? []).entries()) {
		files.push(await toJpeg(asset.uri, asset.fileName || `${baseName}${index > 0 ? ` ${index + 1}` : ""}`))
	}
	return files
}

export async function takePhoto(): Promise<LocalFile[]> {
	const permission = await ImagePicker.requestCameraPermissionsAsync()
	if (!permission.granted) {
		const open = await confirmAction({ title: "Camera is not allowed", message: "Allow the camera for this app in the phone's settings to take photos of receipts.", confirmLabel: "Open settings", cancelLabel: "Not now" })
		if (open) await Linking.openSettings()
		return []
	}
	const time = new Date()
	const clock = [time.getHours(), time.getMinutes(), time.getSeconds()].map((part) => String(part).padStart(2, "0")).join("")
	const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 1 })
	// the camera's own file names are long random codes
	const named = result.canceled ? result : { ...result, assets: result.assets.map((asset) => ({ ...asset, fileName: undefined })) }
	return photos(named, `Receipt ${todayInput()} ${clock}`)
}

export async function choosePhotos(room: number): Promise<LocalFile[]> {
	const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1, allowsMultipleSelection: room > 1, selectionLimit: room })
	return photos(result, `Photo ${todayInput()}`)
}

export async function chooseFiles(): Promise<LocalFile[]> {
	const result = await DocumentPicker.getDocumentAsync({ type: ACCEPTED_TYPES, multiple: true, copyToCacheDirectory: true })
	return (result.assets ?? []).map((asset) => ({ uri: asset.uri, name: asset.name, type: asset.mimeType || typeOf(asset.name), size: asset.size ?? new File(asset.uri).size ?? 0 }))
}

function typeOf(name: string): string {
	const extension = name.slice(name.lastIndexOf(".") + 1).toLowerCase()
	return { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" }[extension] ?? "application/octet-stream"
}

// ---- opening saved files ------------------------------------------------------------------------------------------

/** Downloads once; opening the same attachment again uses the copy until sign-out empties the folder. */
const downloaded = new Map<string, string>()

export async function downloadAttachment(userId: number, attachment: ExpenseAttachment): Promise<File> {
	const key = `${userId}:${attachment.id}`
	const known = downloaded.get(key)
	if (known) {
		const file = new File(known)
		if (file.exists) return file
	}
	const token = tokenHolder.get() ?? ""
	try {
		const file = await File.downloadFileAsync(API_URL + expenseService.attachmentPath(userId, attachment.expense_id, attachment.id), temporaryFile(attachment.file_name), { headers: { Authorization: "Bearer " + token }, idempotent: true })
		downloaded.set(key, file.uri)
		return file
	} catch (error) {
		const status = /status:?\s*(\d{3})/.exec(String((error as Error)?.message ?? ""))?.[1]
		if (status === "401") tokenHolder.reportUnauthorized(token)
		if (status === "404") throw new Error("This file is no longer available")
		throw new Error(status ? "Couldn't open the file, please try again" : NO_CONNECTION)
	}
}

export function isImage(attachment: ExpenseAttachment): boolean {
	return fileKind(attachment.content_type) === "IMG"
}

export async function shareFile(file: File, attachment: ExpenseAttachment): Promise<void> {
	await Sharing.shareAsync(file.uri, { mimeType: attachment.content_type, dialogTitle: attachment.file_name, UTI: attachment.content_type === "application/pdf" ? "com.adobe.pdf" : undefined })
}

/** Android opens the phone's PDF app; iPhones show the file in the share panel, which includes a preview. */
export async function openPdf(file: File, attachment: ExpenseAttachment): Promise<void> {
	if (Platform.OS === "android") {
		try {
			await IntentLauncher.startActivityAsync("android.intent.action.VIEW", { data: file.contentUri, type: attachment.content_type, flags: FLAG_GRANT_READ_URI_PERMISSION })
			return
		} catch {
			// no app on this phone opens PDFs: offer the share panel instead
		}
	}
	await shareFile(file, attachment)
}

/** Resolves to true when a copy was saved. iPhones save through the share panel ("Save to Files"), which says so itself. */
export async function saveCopy(file: File, attachment: ExpenseAttachment): Promise<boolean> {
	if (Platform.OS !== "android") {
		await shareFile(file, attachment)
		return false
	}
	let folder: Directory
	try {
		folder = await Directory.pickDirectoryAsync()
	} catch {
		return false // closed without choosing a folder
	}
	const copy = folder.createFile(attachment.file_name, attachment.content_type)
	await copy.write(await file.bytes())
	return true
}
