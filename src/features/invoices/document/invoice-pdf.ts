import { Asset } from "expo-asset"
import type { BusinessBrand } from "@/core/types/auth-types"
import { Directory, File } from "expo-file-system"
import * as Print from "expo-print"
import { Platform } from "react-native"
import Share from "@/native/share"

import type { Invoice } from "@/core/types/invoice-types"
import type { CompanyDetails } from "@/core/types/setting-types"
import { invoiceFileName } from "@/core/utils/invoice-share"
import { temporaryFile } from "@/storage/files"
import { buildInvoiceHtml } from "./invoice-html"
import type { DocumentFonts } from "./invoice-html"

const A4 = { width: 595, height: 842 }
/** 8 mm in points, the web's print margin. Android takes it from the @page rule in the document. */
const MARGIN = 22.68

let fonts: Promise<DocumentFonts> | null = null

async function readFont(source: number): Promise<string> {
	const asset = await Asset.fromModule(source).downloadAsync()
	return new File(asset.localUri ?? asset.uri).base64()
}

/** The fonts as text inside the document: the print engine cannot open files of the app. Read once. */
export function documentFonts(): Promise<DocumentFonts> {
	fonts ??= Promise.all([
		readFont(require("@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf")),
		readFont(require("@expo-google-fonts/arimo/700Bold/Arimo_700Bold.ttf")),
		readFont(require("@expo-google-fonts/arimo/400Regular_Italic/Arimo_400Regular_Italic.ttf")),
		readFont(require("@expo-google-fonts/arimo/700Bold_Italic/Arimo_700Bold_Italic.ttf")),
	]).then(
		([regular, bold, italic, boldItalic]) => ({ regular, bold, italic, boldItalic }),
		(problem) => {
			fonts = null
			throw problem
		},
	)
	return fonts
}

/** Makes the PDF, named Invoice-<number>.pdf like on the web. */
export async function createInvoicePdf(invoice: Invoice, company: CompanyDetails, logo?: string, brand?: BusinessBrand | null): Promise<File> {
	const ios = Platform.OS === "ios"
	// Without the fonts the page falls back to Arial/Helvetica: a slightly different look is better than no PDF.
	const embedded = await documentFonts().catch(() => undefined)
	const html = buildInvoiceHtml(invoice, company, { fonts: embedded, target: "print", scale: ios ? 0.75 : 1, logo, brand })
	// The PDF comes back as base64 and is written to our own folder. Moving the printed file is refused in Expo Go:
	// expo-print writes it outside the folders this app may change there.
	const printed = await Print.printToFileAsync({ html, base64: true, ...A4, ...(ios ? { margins: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN } } : { textZoom: 100 }) })
	if (!printed.base64) throw new Error("The print engine returned an empty PDF")
	const file = temporaryFile(invoiceFileName(invoice.invoice_number))
	await file.write(printed.base64, { encoding: "base64" })
	removeQuietly(printed.uri)
	return file
}

/** The print engine's own copy is not needed any more; where it may not be removed, the system clears it later. */
function removeQuietly(uri: string): void {
	try {
		const copy = new File(uri)
		if (copy.exists) copy.delete()
	} catch {
		// outside this app's folders (Expo Go): left for the system to clear
	}
}

/** Opens the phone's print dialog with the same PDF that is shared. */
export async function printPdf(file: File): Promise<void> {
	try {
		await Print.printAsync({ uri: file.uri })
	} catch (problem) {
		// iOS reports a closed dialog as a failure
		if (!/did not complete|cancel/i.test(String((problem as Error)?.message))) throw problem
	}
}

/** Lets the user choose where to keep the file. Resolves to false when they close the chooser. */
export async function saveToPhone(file: File, mimeType: string): Promise<boolean> {
	if (Platform.OS === "ios") {
		const result = await Share.open({ url: file.uri, type: mimeType, saveToFiles: true, failOnCancel: false })
		return result.success !== false
	}
	let folder: Directory
	try {
		folder = await Directory.pickDirectoryAsync()
	} catch {
		return false
	}
	const copy = folder.createFile(file.name, mimeType)
	await copy.write(await file.bytes())
	return true
}
