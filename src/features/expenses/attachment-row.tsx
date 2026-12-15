import type { ReactNode } from "react"
import { useState } from "react"
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native"

import type { ExpenseAttachment } from "@/core/types/expense-types"
import { formatFileSize } from "@/core/utils/attachments"
import { showToast } from "@/core/utils/toast"
import { useUserId } from "@/hooks/use-session"
import { colors } from "@/theme/theme"
import { Icon } from "@/ui/icon"
import { IconButton } from "@/ui/controls"
import { ActionSheet } from "@/ui/sheet"
import { Txt } from "@/ui/text"
import { downloadAttachment, isImage, openPdf, saveCopy, shareFile } from "./attachment-files"
import { ImageViewer } from "./image-viewer"

/** One file in a list: what kind it is, its name and size, and a button on the right. */
export function FileRow({ image, name, note, onPress, right }: { image: boolean; name: string; note: string; onPress?: () => void; right: ReactNode }) {
	return (
		<View style={styles.row}>
			<Pressable accessibilityRole={onPress ? "button" : undefined} accessibilityLabel={onPress ? `Open ${name}` : undefined} disabled={!onPress} onPress={onPress} style={styles.main}>
				<View style={styles.kind}>
					<Icon name={image ? "image" : "document"} size={18} color={colors.accent} />
				</View>
				<View style={{ flex: 1 }}>
					<Txt v="strong" numberOfLines={1} color={onPress ? colors.accent : colors.ink}>
						{name}
					</Txt>
					<Txt v="caption">{note}</Txt>
				</View>
			</Pressable>
			{right}
		</View>
	)
}

/** A file saved on an expense. Tapping opens it; the menu shares it or saves a copy to the phone. */
export function SavedAttachmentRow({ attachment, onRemove, disabled }: { attachment: ExpenseAttachment; onRemove?: () => void; disabled?: boolean }) {
	const userId = useUserId()
	const [busy, setBusy] = useState(false)
	const [viewing, setViewing] = useState("")
	const [menu, setMenu] = useState(false)

	const run = async (work: (file: Awaited<ReturnType<typeof downloadAttachment>>) => Promise<void>, failure: string) => {
		if (busy) return
		setBusy(true)
		try {
			const file = await downloadAttachment(userId, attachment).catch((error: Error) => {
				showToast(error.message, "error")
				return null
			})
			if (file) await work(file)
		} catch {
			showToast(failure, "error")
		} finally {
			setBusy(false)
		}
	}
	const open = () =>
		run(async (file) => {
			if (isImage(attachment)) setViewing(file.uri)
			else await openPdf(file, attachment)
		}, "Couldn't open the file, please try again")
	const share = () => run((file) => shareFile(file, attachment), "Could not share the file")
	const save = () =>
		run(async (file) => {
			if (await saveCopy(file, attachment)) showToast(`${attachment.file_name} saved`)
		}, "Could not save the file")

	return (
		<>
			<FileRow
				image={isImage(attachment)}
				name={attachment.file_name}
				note={formatFileSize(attachment.size_bytes)}
				onPress={() => void open()}
				right={
					busy ? (
						<ActivityIndicator color={colors.accent} style={{ width: 44 }} />
					) : onRemove ? (
						<IconButton kind="plain" icon="close" color={colors.textMuted} label={`Remove ${attachment.file_name}`} disabled={disabled} onPress={onRemove} />
					) : (
						<IconButton kind="plain" icon="download" color={colors.textMuted} label={`Share or save ${attachment.file_name}`} onPress={() => setMenu(true)} />
					)
				}
			/>
			{menu ? (
				<ActionSheet
					title={attachment.file_name}
					onClose={() => setMenu(false)}
					actions={[
						{ label: "Open", icon: "eye", onPress: () => void open() },
						{ label: "Share", icon: "share", onPress: () => void share() },
						{ label: "Save to phone", icon: "download", onPress: () => void save() },
					]}
				/>
			) : null}
			{viewing ? <ImageViewer uri={viewing} name={attachment.file_name} onClose={() => setViewing("")} onShare={() => void share()} /> : null}
		</>
	)
}

const styles = StyleSheet.create({
	row: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 56 },
	main: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
	kind: { width: 36, height: 36, borderRadius: 11, backgroundColor: colors.accentSoft, alignItems: "center", justifyContent: "center" },
})
