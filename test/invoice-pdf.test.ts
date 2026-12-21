import * as Print from "expo-print"

import { createInvoicePdf } from "@/features/invoices/document/invoice-pdf"
import { temporaryFile } from "@/storage/files"
import { company, makeInvoice } from "./fixtures/invoice"

// Expo Go: files outside the app's own folders may be read by the print engine but not moved or removed by the app.
const refused = () => {
	throw new Error("Missing 'WRITE' permission for accessing the file.")
}

jest.mock("expo-print", () => ({ printToFileAsync: jest.fn(), printAsync: jest.fn() }))
jest.mock("expo-asset", () => ({ Asset: { fromModule: () => ({ downloadAsync: () => Promise.reject(new Error("asset not served")) }) } }))
jest.mock("expo-file-system", () => ({
	File: class {
		uri: string
		constructor(uri: string) {
			this.uri = uri
		}
		get exists() {
			return true
		}
		move = jest.fn(refused)
		delete = jest.fn(refused)
		base64 = jest.fn()
	},
	Directory: class {},
}))
jest.mock("@/native/share", () => ({ __esModule: true, default: {} }))
jest.mock("@/storage/files", () => ({ temporaryFile: jest.fn((name: string) => ({ name, uri: `file:///cache/cloudhouse/1/${name}`, write: jest.fn().mockResolvedValue(undefined) })) }))

describe("invoice PDF", () => {
	it("is written to the app's own folder from base64, without moving the printed file", async () => {
		jest.mocked(Print.printToFileAsync).mockResolvedValue({ uri: "file:///data/cache/Print/x.pdf", numberOfPages: 1, base64: "JVBERi0=" })
		const file = await createInvoicePdf(makeInvoice(), company)
		expect(Print.printToFileAsync).toHaveBeenCalledWith(expect.objectContaining({ base64: true, width: 595, height: 842 }))
		expect(temporaryFile).toHaveBeenCalledWith("Invoice-INV-2026-0001.pdf")
		expect(file.write).toHaveBeenCalledWith("JVBERi0=", { encoding: "base64" })
	})

	it("is still made when the fonts cannot be read: the system font is used", async () => {
		jest.mocked(Print.printToFileAsync).mockResolvedValue({ uri: "file:///data/cache/Print/y.pdf", numberOfPages: 1, base64: "JVBERi0=" })
		await expect(createInvoicePdf(makeInvoice(), company)).resolves.toBeTruthy()
		const html = jest.mocked(Print.printToFileAsync).mock.calls.at(-1)?.[0]?.html
		expect(html).not.toContain("@font-face")
		expect(html).toContain("TAX INVOICE")
	})

	it("fails with a reason when the print engine returns nothing", async () => {
		jest.mocked(Print.printToFileAsync).mockResolvedValue({ uri: "file:///data/cache/Print/z.pdf", numberOfPages: 1 })
		await expect(createInvoicePdf(makeInvoice(), company)).rejects.toThrow("empty PDF")
	})
})
