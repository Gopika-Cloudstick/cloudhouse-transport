import * as Clipboard from "expo-clipboard"
import type { File } from "expo-file-system"
import * as MailComposer from "expo-mail-composer"
import { useEffect, useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import Share, { Social } from "react-native-share"

import type { Invoice } from "@/core/types/invoice-types"
import type { Setting } from "@/core/types/setting-types"
import { getErrorMessage } from "@/core/utils/error"
import { customerLabel } from "@/core/utils/format"
import { invoiceFileName, shareMessage, shareSubject, whatsappNumber } from "@/core/utils/invoice-share"
import { showToast } from "@/core/utils/toast"
import { useSetting } from "@/hooks/queries"
import { colors } from "@/theme/theme"
import { Button, TextLink } from "@/ui/controls"
import { TextField } from "@/ui/fields"
import { Icon } from "@/ui/icon"
import type { IconName } from "@/ui/icon"
import { Loading, Notice } from "@/ui/layout"
import { Sheet } from "@/ui/sheet"
import { Txt } from "@/ui/text"
import { createInvoicePdf, saveToPhone } from "./document/invoice-pdf"

export function ShareInvoiceSheet({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
	const setting = useSetting()
	return (
		<Sheet title="Share invoice" onClose={onClose}>
			<Txt v="muted" style={{ marginTop: -10 }}>
				{`${invoice.invoice_number} · ${customerLabel(invoice.customer)}`}
			</Txt>
			{setting.data ? (
				<ShareContent invoice={invoice} company={setting.data} />
			) : setting.isError ? (
				<Notice tone="danger" text={getErrorMessage(setting.error)}>
					<Button small kind="outline" label="Try again" onPress={() => void setting.refetch()} />
				</Notice>
			) : (
				<Loading />
			)}
		</Sheet>
	)
}

function ShareContent({ invoice, company }: { invoice: Invoice; company: Setting }) {
	const [message, setMessage] = useState(() => shareMessage(invoice, company.company_name))
	// the PDF is made as soon as the sheet opens, so sharing starts at once
	const [pdf, setPdf] = useState<File | null>(null)
	const [failed, setFailed] = useState(false)
	const [attempt, setAttempt] = useState(0)
	const [busy, setBusy] = useState(false)
	const { customer } = invoice
	const subject = shareSubject(invoice, company.company_name)
	const number = whatsappNumber(customer.phone ?? "", customer.country ?? "")

	useEffect(() => {
		let active = true
		createInvoicePdf(invoice, company).then(
			(file) => active && setPdf(file),
			() => active && setFailed(true),
		)
		return () => {
			active = false
		}
		// the document is made from the invoice as it was when the sheet opened
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [attempt])

	/** One thing at a time: a second tap while an app is opening would open it twice. */
	const run = async (work: (file: File) => Promise<void>) => {
		if (!pdf || busy) return
		setBusy(true)
		try {
			await work(pdf)
		} catch {
			showToast("Could not share the PDF", "error")
		} finally {
			setBusy(false)
		}
	}

	const shareMenu = (file: File) => Share.open({ url: file.uri, type: "application/pdf", title: subject, subject, message, failOnCancel: false }).then(() => undefined)

	const whatsapp = async (file: File) => {
		// some versions of WhatsApp drop the text when a file is attached, so it is also ready to paste
		await Clipboard.setStringAsync(message)
		try {
			await Share.shareSingle({ social: Social.Whatsapp, url: file.uri, type: "application/pdf", message, title: subject, filename: file.name })
		} catch {
			// WhatsApp is not installed, or only WhatsApp Business is: let the user pick the app
			await shareMenu(file)
		}
	}

	const email = async (file: File) => {
		if (!(await MailComposer.isAvailableAsync().catch(() => false))) return shareMenu(file)
		await MailComposer.composeAsync({ recipients: customer.email ? [customer.email] : [], subject, body: message, attachments: [file.uri] })
	}

	const copy = async () => {
		await Clipboard.setStringAsync(message)
		showToast("Message copied")
	}

	const off = !pdf || busy
	return (
		<>
			<View style={[styles.file, failed && { backgroundColor: colors.dangerSoft }]} accessibilityLiveRegion="polite">
				<Icon name="document" color={failed ? colors.danger : colors.accent} />
				<Txt v="strong" numberOfLines={1} style={{ flex: 1 }} color={failed ? colors.danger : colors.ink}>
					{failed ? "PDF could not be created" : pdf ? invoiceFileName(invoice.invoice_number) : "Preparing the PDF…"}
				</Txt>
				{failed ? (
					<TextLink
						label="Try again"
						onPress={() => {
							setFailed(false)
							setAttempt(attempt + 1)
						}}
					/>
				) : null}
			</View>
			<TextField label="Message" multiline value={message} onChangeText={setMessage} />
			<View style={styles.options}>
				<Option icon="phone" title="WhatsApp" text={number ? `+${number}` : "Choose a contact"} disabled={off} onPress={() => void run(whatsapp)} />
				<Option icon="mail" title="Email" text={customer.email || "Enter the address"} disabled={off} onPress={() => void run(email)} />
				<Option
					icon="download"
					title="Save PDF"
					text="Save the invoice file"
					disabled={off}
					onPress={() =>
						void run(async (file) => {
							if (await saveToPhone(file, "application/pdf")) showToast(`${file.name} saved`)
						})
					}
				/>
				<Option icon="share" title="Other apps" text="Open the share menu" disabled={off} onPress={() => void run(shareMenu)} />
				<Option icon="copy" title="Copy message" text="Paste it anywhere" onPress={() => void copy()} wide />
			</View>
			<Txt v="caption">If WhatsApp sends the PDF without the text, paste it: the message is copied for you.</Txt>
		</>
	)
}

function Option({ icon, title, text, onPress, disabled = false, wide = false }: { icon: IconName; title: string; text: string; onPress: () => void; disabled?: boolean; wide?: boolean }) {
	return (
		<Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${text}`} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.option, wide && { flexBasis: "100%" }, { opacity: disabled ? 0.5 : 1 }, pressed && { backgroundColor: colors.track }]}>
			<Icon name={icon} color={colors.accent} />
			<View style={{ flex: 1 }}>
				<Txt v="strong">{title}</Txt>
				<Txt v="caption" numberOfLines={1}>
					{text}
				</Txt>
			</View>
		</Pressable>
	)
}

const styles = StyleSheet.create({
	file: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, paddingHorizontal: 14, borderRadius: 14, backgroundColor: colors.accentSoft },
	options: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
	option: { flexGrow: 1, flexBasis: "45%", flexDirection: "row", alignItems: "center", gap: 10, minHeight: 60, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: colors.inputLine, backgroundColor: colors.card },
})
