import { router } from "expo-router"
import { StyleSheet, View } from "react-native"

import type { Expense } from "@/core/types/expense-types"
import { formatDate, formatMoney, plural } from "@/core/utils/format"
import { colors, type Tone } from "@/theme/theme"
import { IconTile } from "@/ui/controls"
import { Icon, type IconName } from "@/ui/icon"
import { PressCard } from "@/ui/layout"
import { Txt } from "@/ui/text"

// Categories are typed by the company, so the icon is guessed from words in the name.
const LOOKS: { words: RegExp; icon: IconName; tone: Tone }[] = [
	{ words: /fuel|diesel|petrol|gas\b|oil/i, icon: "fuel", tone: "warning" },
	{ words: /tyre|tire|wheel|maint|service|wash/i, icon: "wheel", tone: "danger" },
	{ words: /part|repair|spare|workshop|tool|equip/i, icon: "tool", tone: "accent" },
	{ words: /rent|office|utilit|electric|water|internet|accommodation|house/i, icon: "home", tone: "success" },
	{ words: /salar|wage|staff|driver|labou?r|visa|commission/i, icon: "customers", tone: "accent" },
	{ words: /toll|salik|parking|transport|vehicle|truck|deliver|travel|fine/i, icon: "truck", tone: "neutral" },
	{ words: /bank|loan|insur|tax|fee|licen|charge/i, icon: "bank", tone: "success" },
	{ words: /phone|mobile|telecom/i, icon: "phone", tone: "neutral" },
]

export function categoryLook(name: string): { icon: IconName; tone: Tone } {
	return LOOKS.find((look) => look.words.test(name)) ?? { icon: "receipt", tone: "neutral" }
}

export function creatorName(expense: Pick<Expense, "created_by_name" | "created_by_active">): string {
	return expense.created_by_name && expense.created_by_name + (expense.created_by_active ? "" : " (inactive)")
}

/** One expense in the list; opens its details. */
export function ExpenseCard({ expense, showCreator }: { expense: Expense; showCreator: boolean }) {
	const look = categoryLook(expense.category_name)
	const creator = showCreator ? creatorName(expense) : ""
	const extra = [expense.reference, expense.notes].filter(Boolean).join(" · ")
	return (
		<PressCard onPress={() => router.push(`/expenses/${expense.id}`)} label={`${expense.description}, ${expense.category_name}, ${formatMoney(expense.amount)}, ${formatDate(expense.expense_date)}`} style={styles.card}>
			<IconTile icon={look.icon} tone={look.tone} />
			<View style={styles.main}>
				<Txt v="strong" numberOfLines={1}>
					{expense.description}
				</Txt>
				<Txt v="caption" numberOfLines={1} style={styles.line}>{`${expense.category_name} · ${formatDate(expense.expense_date)}`}</Txt>
				<Txt v="caption" numberOfLines={1} style={styles.line}>
					{[expense.mode, expense.bank_name, creator && `by ${creator}`].filter(Boolean).join(" · ")}
				</Txt>
				{extra ? (
					<Txt v="caption" numberOfLines={1} style={styles.line}>
						{extra}
					</Txt>
				) : null}
			</View>
			<View style={styles.right}>
				<Txt v="amountS">{formatMoney(expense.amount)}</Txt>
				{expense.attachment_count > 0 ? (
					<View style={styles.files}>
						<Icon name="paperclip" size={13} color={colors.subtle} />
						<Txt v="caption">{plural(expense.attachment_count, "file")}</Txt>
					</View>
				) : null}
			</View>
		</PressCard>
	)
}

const styles = StyleSheet.create({
	card: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
	main: { flex: 1, minWidth: 0 },
	right: { alignItems: "flex-end", flexShrink: 0 },
	line: { marginTop: 2 },
	files: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 4 },
})
