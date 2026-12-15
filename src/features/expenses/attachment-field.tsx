import { useState } from "react"
import { View } from "react-native"

import type { ExpenseAttachment } from "@/core/types/expense-types"
import { addFiles, fileKind, formatFileSize, MAX_ATTACHMENTS } from "@/core/utils/attachments"
import type { LocalFile } from "@/core/utils/attachments"
import { showToast } from "@/core/utils/toast"
import { colors } from "@/theme/theme"
import { Button, IconButton } from "@/ui/controls"
import { Field } from "@/ui/fields"
import { Card } from "@/ui/layout"
import { ActionSheet } from "@/ui/sheet"
import { Txt } from "@/ui/text"
import { chooseFiles, choosePhotos, takePhoto } from "./attachment-files"
import { FileRow, SavedAttachmentRow } from "./attachment-row"

interface Props {
	/** files already saved on the expense and still kept */
	saved: ExpenseAttachment[]
	/** files added in this form, uploaded when the form is saved */
	files: LocalFile[]
	disabled: boolean
	onFilesChange: (files: LocalFile[]) => void
	onRemoveSaved: (attachmentId: number) => void
}

/** Receipts and bills: up to 5 photos or PDF / image files of at most 5 MB each. */
export function AttachmentField({ saved, files, disabled, onFilesChange, onRemoveSaved }: Props) {
	const [choosing, setChoosing] = useState(false)
	const [preparing, setPreparing] = useState(false)
	const [problems, setProblems] = useState<string[]>([])
	const count = saved.length + files.length
	const room = MAX_ATTACHMENTS - count

	const add = async (pick: () => Promise<LocalFile[]>) => {
		setPreparing(true)
		try {
			const picked = await pick()
			const result = addFiles(files, picked, saved.length)
			setProblems(result.problems)
			if (result.files.length !== files.length) onFilesChange(result.files)
		} catch {
			showToast("Could not add the file, please try again", "error")
		}
		setPreparing(false)
	}

	return (
		<Field label="Attachments" optional error={problems.join("\n")} hint={`Bills and receipts. PDF, JPG, PNG or WEBP · up to 5 MB each · ${MAX_ATTACHMENTS} files at most`}>
			<View style={{ gap: 10 }}>
				{count > 0 ? (
					<Card padded={false}>
						{saved.map((attachment) => (
							<SavedAttachmentRow key={"saved-" + attachment.id} attachment={attachment} disabled={disabled} onRemove={() => onRemoveSaved(attachment.id)} />
						))}
						{files.map((file, index) => (
							<FileRow
								key={`${index}-${file.uri}`}
								image={fileKind(file.type || file.name) === "IMG"}
								name={file.name}
								note={`${formatFileSize(file.size)} · new`}
								right={
									<IconButton
										kind="plain"
										icon="close"
										color={colors.textMuted}
										label={`Remove ${file.name}`}
										disabled={disabled}
										onPress={() => {
											setProblems([])
											onFilesChange(files.filter((_, other) => other !== index))
										}}
									/>
								}
							/>
						))}
					</Card>
				) : null}
				{room > 0 ? (
					<Button small kind="outline" icon="plus" label={preparing ? "Preparing…" : "Add a photo or file"} busy={preparing} disabled={disabled} onPress={() => setChoosing(true)} />
				) : (
					<Txt v="strong">{`${MAX_ATTACHMENTS} files attached (the most allowed)`}</Txt>
				)}
				{choosing ? (
					<ActionSheet
						title="Add a photo or file"
						onClose={() => setChoosing(false)}
						actions={[
							{ label: "Take a photo", icon: "camera", onPress: () => void add(takePhoto) },
							{ label: "Choose photos", icon: "image", onPress: () => void add(() => choosePhotos(room)) },
							{ label: "Choose files", icon: "document", onPress: () => void add(chooseFiles) },
						]}
					/>
				) : null}
			</View>
		</Field>
	)
}
