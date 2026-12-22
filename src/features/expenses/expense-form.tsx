import { useState } from "react"

import { BankField } from "@/features/banks/bank-field"
import { checkExpense, cleanText, EARLIEST_EXPENSE_DATE } from "@/core/rules/expense-rules"
import type { ExpenseField } from "@/core/rules/expense-rules"
import { expenseService } from "@/core/services/expenseService"
import { BANK_PAYMENT_MODES, PAYMENT_MODES } from "@/core/types/api-types"
import type { Expense, ExpensePayload } from "@/core/types/expense-types"
import type { LocalFile } from "@/core/utils/attachments"
import { confirmAction } from "@/core/utils/confirm"
import { getErrorMessage } from "@/core/utils/error"
import { formatDateTime, formatMoney, toDateInput, todayInput, withCurrency } from "@/core/utils/format"
import { showToast } from "@/core/utils/toast"
import type { FormErrors } from "@/core/utils/validation"
import { refreshAfter } from "@/hooks/query-client"
import { useLeaveGuard, useSave } from "@/hooks/use-form-save"
import { useUserId } from "@/hooks/use-session"
import { Button, ChoiceChips } from "@/ui/controls"
import { DateField, Field, NumberField, TextField } from "@/ui/fields"
import { FormPage, Notice } from "@/ui/layout"
import { AttachmentField } from "./attachment-field"
import { CategoryField } from "./category-field"

const MODES = PAYMENT_MODES.map((mode) => ({ value: mode, label: mode }))
/** A matching expense this recent is the one that was just sent. */
const JUST_NOW = 15 * 60 * 1000

function initialForm(expense: Expense | null) {
	return {
		date: expense ? toDateInput(expense.expense_date) : todayInput(),
		categoryId: expense ? String(expense.category_id) : "",
		description: expense?.description ?? "",
		amount: expense ? String(expense.amount) : "",
		mode: expense?.mode ?? ("Cash" as const),
		bankName: expense?.bank_name ?? "",
		reference: expense?.reference ?? "",
		notes: expense?.notes ?? "",
	}
}

type Form = ReturnType<typeof initialForm>

/** Add an expense, or edit one when `expense` is given (with its attachments loaded). */
export function ExpenseForm({ expense }: { expense: Expense | null }) {
	const userId = useUserId()
	const [initial] = useState(() => initialForm(expense))
	const [form, setForm] = useState<Form>(initial)
	const [errors, setErrors] = useState<FormErrors<ExpenseField>>({})
	const [files, setFiles] = useState<LocalFile[]>([])
	const [removedIds, setRemovedIds] = useState<number[]>([])
	const [progress, setProgress] = useState<number | null>(null)
	const [checking, setChecking] = useState(false)
	const { saving, error, unconfirmed, save, reset, setError } = useSave()
	const dirty = files.length > 0 || removedIds.length > 0 || (Object.keys(initial) as (keyof Form)[]).some((key) => form[key] !== initial[key])
	const { finish, leave } = useLeaveGuard({ dirty, saving })
	const hasBank = BANK_PAYMENT_MODES.includes(form.mode)
	const locked = saving || unconfirmed

	const set = <K extends keyof Form>(key: K, value: Form[K]) => {
		setForm((current) => ({ ...current, [key]: value }))
		setErrors((current) => ({ ...current, [key === "categoryId" ? "category" : key]: undefined }))
	}

	const payload: ExpensePayload = {
		expense_date: form.date,
		category_id: Number(form.categoryId),
		description: cleanText(form.description),
		amount: Number(form.amount),
		mode: form.mode,
		bank_name: hasBank ? form.bankName : "",
		reference: form.reference.trim(),
		notes: form.notes.trim(),
		remove_attachment_ids: removedIds,
	}

	const done = () => {
		showToast(`Expense of ${formatMoney(payload.amount)} ${expense ? "updated" : "recorded"}`)
		void refreshAfter("expenses")
		finish(leave)
	}

	const submit = async () => {
		const found = checkExpense(form)
		setErrors(found)
		if (Object.keys(found).length > 0) return setError("Please check the marked fields")
		const onProgress = files.length > 0 ? setProgress : undefined
		const saved = await save(
			async () => {
				if (expense) await expenseService.update(userId, expense.id, payload, files, onProgress)
				else await expenseService.create(userId, payload, files, onProgress)
			},
			// sending an edit again would attach its new files a second time
			!expense || files.length > 0,
		)
		setProgress(null)
		if (saved) done()
	}

	const sameDetails = (other: Expense) =>
		toDateInput(other.expense_date) === payload.expense_date &&
		other.category_id === payload.category_id &&
		other.description === payload.description &&
		other.amount === payload.amount &&
		other.mode === payload.mode &&
		(other.reference ?? "") === payload.reference

	const wasSaved = async (): Promise<boolean> => {
		if (expense) {
			const current = await expenseService.getById(userId, expense.id)
			const names = (current.attachments ?? []).map((attachment) => attachment.file_name)
			return sameDetails(current) && current.attachment_count === (expense.attachment_count ?? 0) - removedIds.length + files.length && files.every((file) => names.includes(file.name))
		}
		const list = await expenseService.list(userId, { from_date: form.date, to_date: form.date, category_id: payload.category_id, page: 1, limit: 100 })
		const matches = (list.data ?? []).filter((other) => other.created_by === userId && sameDetails(other)).sort((a, b) => b.id - a.id)
		if (matches.length === 0) return false
		if (Math.abs(Date.now() - new Date(matches[0].created_at).getTime()) < JUST_NOW) return true
		return confirmAction({
			title: "Is this the expense?",
			message: `The same expense is already recorded, saved on ${formatDateTime(matches[0].created_at)}. Is it the one you were saving?`,
			confirmLabel: "Yes, it is saved",
			cancelLabel: "No",
		})
	}

	const check = async () => {
		setChecking(true)
		try {
			if (await wasSaved()) done()
			else {
				reset()
				showToast("It was not saved. You can save it again", "error")
			}
		} catch (problem) {
			showToast(getErrorMessage(problem), "error")
		}
		setChecking(false)
	}

	const saveLabel = saving ? (progress !== null && progress < 100 ? `Uploading… ${progress}%` : "Saving…") : expense ? "Save changes" : "Add expense"
	return (
		<FormPage title={expense ? "Edit expense" : "Add expense"} onBack={leave} footer={<Button label={saveLabel} busy={saving} disabled={unconfirmed} onPress={() => void submit()} style={{ flex: 1 }} />}>
			<NumberField label={withCurrency("Amount") + " *"} large placeholder="0.00" value={form.amount} editable={!locked} error={errors.amount} onChangeText={(value) => set("amount", value)} />
			<DateField label="Date *" min={EARLIEST_EXPENSE_DATE} max={todayInput()} value={form.date} disabled={locked} error={errors.date} onChange={(value) => set("date", value)} />
			<CategoryField value={form.categoryId} saved={expense ? { id: String(expense.category_id), name: expense.category_name } : undefined} disabled={locked} error={errors.category} onChange={(value) => set("categoryId", value)} />
			<TextField label="Description *" maxLength={200} placeholder="e.g. Diesel for truck DXB 12345" value={form.description} editable={!locked} error={errors.description} onChangeText={(value) => set("description", value)} />
			<Field label="Payment mode *">
				<ChoiceChips label="Payment mode" options={MODES} value={form.mode} disabled={locked} onChange={(value) => set("mode", value)} />
			</Field>
			{hasBank ? <BankField value={form.bankName} disabled={locked} onChange={(value) => set("bankName", value)} /> : null}
			<TextField label="Reference / receipt no." optional maxLength={100} value={form.reference} editable={!locked} error={errors.reference} onChangeText={(value) => set("reference", value.replace(/[\r\n]+/g, " "))} />
			<TextField label="Remarks / notes" optional multiline maxLength={500} value={form.notes} editable={!locked} error={errors.notes} onChangeText={(value) => set("notes", value)} />
			<AttachmentField
				saved={(expense?.attachments ?? []).filter((attachment) => !removedIds.includes(attachment.id))}
				files={files}
				disabled={locked}
				onFilesChange={setFiles}
				onRemoveSaved={(id) => setRemovedIds((current) => [...current, id])}
			/>
			{error ? (
				<Notice text={unconfirmed ? `${error}. Check before saving again, so it is not recorded twice.` : error} tone={unconfirmed ? "warning" : "danger"}>
					{unconfirmed ? <Button small kind="outline" icon="refresh" label={checking ? "Checking…" : "Check"} busy={checking} onPress={() => void check()} /> : null}
				</Notice>
			) : null}
		</FormPage>
	)
}
