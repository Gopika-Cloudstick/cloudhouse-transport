import * as Clipboard from "expo-clipboard"
import { useState } from "react"
import { StyleSheet, View } from "react-native"

import { showToast } from "@/core/utils/toast"
import { colors } from "@/theme/theme"
import { Button, Row } from "@/ui/controls"
import { Sheet } from "@/ui/sheet"
import { Txt } from "@/ui/text"

export interface GeneratedPassword {
	name: string
	email: string
	password: string
}

/**
 * Shows the generated sign-in details once. Only the Done button closes it: a stray tap outside, or the back button,
 * would lose a password that cannot be shown again.
 */
export function GeneratedPasswordSheet({ details, onDone }: { details: GeneratedPassword; onDone: () => void }) {
	const { name, email, password } = details
	const [copied, setCopied] = useState("")

	const copy = async (text: string, what: string) => {
		try {
			await Clipboard.setStringAsync(text)
			setCopied(what)
		} catch {
			setCopied("")
			showToast("Could not copy. Select the text and copy it", "error")
		}
	}

	return (
		<Sheet onClose={onDone} locked>
			<Txt v="sheetTitle">Staff member added</Txt>
			<Txt v="muted">{`Give these sign-in details to ${name}. The password is shown only now: copy it before closing. If it is lost, use “Reset password” to set a new one.`}</Txt>
			<View style={styles.box}>
				<View>
					<Txt v="caption">Email</Txt>
					<Txt v="strong" selectable>
						{email}
					</Txt>
				</View>
				<Row>
					<View style={{ flex: 1 }}>
						<Txt v="caption">Password</Txt>
						<Txt v="amountL" selectable>
							{password}
						</Txt>
					</View>
					<Button small kind="outline" icon={copied === "password" ? "check" : "copy"} label={copied === "password" ? "Copied" : "Copy"} accessibilityLabel="Copy password" onPress={() => void copy(password, "password")} />
				</Row>
			</View>
			<Row>
				<Button kind="outline" label={copied === "both" ? "Copied" : "Copy both"} onPress={() => void copy(`Email: ${email}\nPassword: ${password}`, "both")} style={{ flex: 1 }} />
				<Button label="Done" onPress={onDone} style={{ flex: 1 }} />
			</Row>
		</Sheet>
	)
}

const styles = StyleSheet.create({ box: { backgroundColor: colors.ground, borderRadius: 16, padding: 14, gap: 12 } })
