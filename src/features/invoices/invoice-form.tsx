import { router } from "expo-router"
import { useState } from "react"
import { Pressable, View } from "react-native"

import { checkInvoiceForm, INVOICE_ON_DUE, emptyLine, formTotals, initialFormState, lineValues, toInvoicePayload, withIssueDate, withPeriodFrom, withVat } from "@/core/rules/invoice-rules"
import type { DeductionState, InvoiceFormState, LineState, ProblemArea } from "@/core/rules/invoice-rules"
import type { Customer } from "@/core/types/customer-types"
import type { Invoice, InvoicePayload } from "@/core/types/invoice-types"
import type { Vehicle } from "@/core/types/vehicle-types"
import { confirmAction } from "@/core/utils/confirm"
import { formatAmount, formatMoney } from "@/core/utils/format"
import { amountInWords, formatNumber, lineTaxable, lineVat, round2 } from "@/core/utils/invoice-calc"
import { colors, fonts } from "@/theme/theme"
import { Button, IconButton, Row, Segmented, TextLink } from "@/ui/controls"
import { DateField, TextField } from "@/ui/fields"
import { Icon } from "@/ui/icon"
import { Card, DetailRow, FormPage, Notice, SectionHeader } from "@/ui/layout"
import { useSetting } from "@/hooks/queries"
import { Txt } from "@/ui/text"
import { DeductionSheet } from "./deduction-sheet"
import { setDraftPreview } from "./document/draft-preview"
import { ItemSheet } from "./item-sheet"

interface Props {
	invoice?: Invoice
	customer: Customer
	/** Null for an older invoice that was created before vehicles existed. */
	vehicle: Vehicle | null
	initialVatIncluded: boolean
	saving: boolean
	/** The last save got no answer: saving again is blocked until `onCheck` has looked for the invoice. */
	unconfirmed?: boolean
	error: string
	onSubmit: (payload: InvoicePayload, total: number) => void
	onCheck?: () => void
	onDirty: (dirty: boolean) => void
	onBack: () => void
	onChangeCustomer?: () => void
}

const VAT_MODES = [
	{ value: "yes", label: "VAT included" },
	{ value: "no", label: "VAT not included" },
]

export function InvoiceForm({ invoice, customer, vehicle, initialVatIncluded, saving, unconfirmed = false, error, onSubmit, onCheck, onDirty, onBack, onChangeCustomer }: Props) {
	const defaultTerms = useSetting().data?.default_payment_terms ?? ""
	const [state, setState] = useState(() => initialFormState(invoice, initialVatIncluded, defaultTerms))
	const [initial] = useState(() => JSON.stringify(state))
	const [showProblems, setShowProblems] = useState(false)
	/** Index of the line being edited; -1 for a new one; null when the editor is closed. */
	const [editing, setEditing] = useState<number | null>(null)
	/** Same as `editing`, for the deduction editor. */
	const [editingDeduction, setEditingDeduction] = useState<number | null>(null)
	const locked = saving || unconfirmed

	const update = (next: InvoiceFormState) => {
		setState(next)
		onDirty(JSON.stringify(next) !== initial)
	}
	const change = (patch: Partial<InvoiceFormState>) => update({ ...state, ...patch })

	const problems = showProblems ? checkInvoiceForm(state) : []
	const problemIn = (...areas: ProblemArea[]) => problems.find((problem) => areas.includes(problem.area))?.message
	const totals = formTotals(state)
	// a new form starts with one blank line; it is only shown as an item once something was typed in it
	const isBlank = (line: LineState) => line.description.trim() === "" && line.unit_price === ""
	const shown = state.lines.map((line, index) => ({ line, index })).filter(({ line }) => !isBlank(line))
	const hasVat = state.lines.some((line) => !isBlank(line) && lineValues(line, state.vatIncluded).tax_percent > 0)

	const saveLine = (line: LineState) => {
		const lines = editing === null || editing < 0 ? [...state.lines.filter((other) => !isBlank(other)), line] : state.lines.map((other, index) => (index === editing ? line : other))
		change({ lines })
	}
	const removeLine = (index: number) => {
		const lines = state.lines.filter((_, position) => position !== index)
		change({ lines: lines.length > 0 ? lines : [emptyLine(state.vatIncluded)] })
	}
	const saveDeduction = (deduction: DeductionState) => {
		const deductions = editingDeduction === null || editingDeduction < 0 ? [...state.deductions, deduction] : state.deductions.map((other, index) => (index === editingDeduction ? deduction : other))
		change({ deductions })
	}
	const removeDeduction = (index: number) => change({ deductions: state.deductions.filter((_, position) => position !== index) })

	const submit = () => {
		setShowProblems(true)
		if (checkInvoiceForm(state).length > 0) return
		onSubmit(toInvoicePayload(state, customer.id, vehicle?.id ?? 0), totals.total)
	}

	const changeVat = async (value: string) => {
		const included = value === "yes"
		if (included === state.vatIncluded) return
		if (shown.length > 0 && !(await confirmAction({ title: included ? "Include VAT?" : "Remove VAT?", message: included ? "Every item will be set to 5% VAT. You can set single items back to 0%." : "Every item will be set to 0% VAT.", confirmLabel: included ? "Include VAT" : "Remove VAT" }))) return
		update(withVat(state, included))
	}

	const preview = () => {
		setDraftPreview({ invoice, customer, vehicle, state })
		router.push("/invoices/preview")
	}

	return (
		<FormPage
			title={invoice ? `Edit ${invoice.invoice_number}` : "New invoice"}
			onBack={onBack}
			right={<IconButton icon="eye" label="Preview the document" onPress={preview} />}
			footer={
				<View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 12 }}>
					<View style={{ flex: 1 }} accessible>
						<Txt v="caption">{state.deductions.length > 0 ? "Net payable" : "Total"}</Txt>
						<Txt v="amountL" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
							{formatMoney(totals.total)}
						</Txt>
					</View>
					<Button label={saving ? "Saving…" : invoice ? "Save changes" : "Create invoice"} busy={saving} disabled={unconfirmed} onPress={submit} />
				</View>
			}
		>
			{error ? (
				<Notice tone={unconfirmed ? "warning" : "danger"} text={unconfirmed ? `${error}. Check before creating it again.` : error}>
					{unconfirmed && onCheck ? <Button small kind="outline" label="Check" onPress={onCheck} /> : null}
				</Notice>
			) : null}
			{problems.length > 0 ? (
				<Notice tone="danger" text="Please fix the following:">
					<View style={{ gap: 4, marginTop: -6 }}>
						{[...new Set(problems.map((problem) => problem.message))].map((message) => (
							<Txt key={message} v="muted" color={colors.danger}>{`•  ${message}`}</Txt>
						))}
					</View>
				</Notice>
			) : null}

			<Card>
				<Row style={{ alignItems: "flex-start" }}>
					<View style={{ flex: 1 }}>
						<Txt v="caption">Customer</Txt>
						<Txt v="strong" style={{ marginTop: 2 }}>
							{customer.company || customer.name}
						</Txt>
					</View>
					<View style={{ flex: 1 }}>
						<Txt v="caption">Vehicle</Txt>
						<Txt v="strong" style={{ marginTop: 2 }}>
							{vehicle?.vehicle_number ?? "—"}
						</Txt>
						{vehicle?.vehicle_type ? <Txt v="caption">{vehicle.vehicle_type}</Txt> : null}
					</View>
				</Row>
				{onChangeCustomer && !locked ? (
					<View style={{ alignItems: "flex-start", marginBottom: -8 }}>
						<TextLink label="Change customer or vehicle" onPress={onChangeCustomer} />
					</View>
				) : null}
			</Card>

			{invoice ? <Segmented label="VAT included or not" options={VAT_MODES} value={state.vatIncluded ? "yes" : "no"} onChange={(value) => void changeVat(value)} disabled={locked} /> : null}

			<SectionHeader title="Dates" />
			<View style={{ flexDirection: "row", gap: 12 }}>
				<View style={{ flex: 1 }}>
					<DateField label="Invoice date" value={state.issueDate} onChange={(value) => update(withIssueDate(state, value))} disabled={locked} />
				</View>
				<View style={{ flex: 1 }}>
					<DateField label="Due date" clearable placeholder={INVOICE_ON_DUE} value={state.dueDate} min={state.issueDate} onChange={(dueDate) => change({ dueDate })} disabled={locked} />
				</View>
			</View>
			{problemIn("dates") ? <Txt v="error">{problemIn("dates")}</Txt> : null}
			<View style={{ flexDirection: "row", gap: 12 }}>
				<View style={{ flex: 1 }}>
					<DateField label="Period from" clearable placeholder="Optional" value={state.periodFrom} onChange={(value) => update(withPeriodFrom(state, value))} disabled={locked} />
				</View>
				<View style={{ flex: 1 }}>
					<DateField label="Period to" clearable placeholder="Optional" value={state.periodTo} min={state.periodFrom} onChange={(periodTo) => change({ periodTo })} disabled={locked} />
				</View>
			</View>
			{problemIn("period") ? <Txt v="error">{problemIn("period")}</Txt> : null}

			<SectionHeader title="Items" />
			{shown.length > 0 ? (
				<Card padded={false}>
					{shown.map(({ line, index }, position) => (
						<ItemRow key={index} line={line} number={position + 1} first={position === 0} vatIncluded={state.vatIncluded} hasVat={hasVat} disabled={locked} onPress={() => setEditing(index)} />
					))}
				</Card>
			) : null}
			{problemIn("items", "total") ? <Txt v="error">{problemIn("items", "total")}</Txt> : null}
			<Button kind="soft" icon="plus" label="Add item" disabled={locked} onPress={() => setEditing(-1)} style={{ minHeight: 50 }} />

			<SectionHeader title="Deductions" />
			{state.deductions.length > 0 ? (
				<Card padded={false}>
					{state.deductions.map((deduction, index) => (
						<DeductionRow key={index} deduction={deduction} number={index + 1} first={index === 0} disabled={locked} onPress={() => setEditingDeduction(index)} />
					))}
				</Card>
			) : null}
			{problemIn("deductions") ? <Txt v="error">{problemIn("deductions")}</Txt> : null}
			<Button kind="soft" icon="plus" label="Add deduction" disabled={locked} onPress={() => setEditingDeduction(-1)} style={{ minHeight: 50 }} />

			<Card style={{ paddingVertical: 10 }}>
				<DetailRow label="Taxable amount" value={formatMoney(totals.taxable)} />
				<DetailRow label="Total VAT" value={formatMoney(totals.vat)} />
				<DetailRow label="Total including VAT" value={formatMoney(totals.beforeDeductions)} />
				{totals.deductions > 0 ? <DetailRow label="Deductions" value={`− ${formatMoney(totals.deductions)}`} /> : null}
				<Row style={{ marginTop: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.line }}>
					<Txt v="strong" style={{ fontSize: 15, fontFamily: fonts.bold }}>
						{state.deductions.length > 0 ? "Net payable" : "Total"}
					</Txt>
					<Txt v="amount">{formatMoney(totals.total)}</Txt>
				</Row>
				{totals.total > 0 ? (
					<Txt v="caption" style={{ marginTop: 6 }}>
						{amountInWords(totals.total)}
					</Txt>
				) : null}
			</Card>

			<SectionHeader title="More details" />
			<TextField label="Ref number" optional maxLength={100} value={state.refNumber} onChangeText={(refNumber) => change({ refNumber })} editable={!locked} />
			<TextField label="Attn" optional maxLength={150} placeholder="Contact person" value={state.attention} onChangeText={(attention) => change({ attention })} editable={!locked} />
			<TextField label="Project name" optional maxLength={150} value={state.projectName} onChangeText={(projectName) => change({ projectName })} editable={!locked} />
			<TextField label="Payment terms" optional maxLength={200} placeholder="e.g. Progress payment" value={state.paymentTerms} onChangeText={(paymentTerms) => change({ paymentTerms })} editable={!locked} />
			<TextField label="Notes" optional multiline placeholder="Shown on the invoice" value={state.notes} onChangeText={(notes) => change({ notes })} editable={!locked} />

			{editing !== null ? (
				<ItemSheet
					line={editing >= 0 ? state.lines[editing] : emptyLine(state.vatIncluded)}
					isNew={editing < 0}
					vatIncluded={state.vatIncluded}
					onSave={saveLine}
					onRemove={() => removeLine(editing)}
					onClose={() => setEditing(null)}
				/>
			) : null}
			{editingDeduction !== null ? (
				<DeductionSheet
					deduction={editingDeduction >= 0 ? state.deductions[editingDeduction] : { description: "", amount: "" }}
					isNew={editingDeduction < 0}
					onSave={saveDeduction}
					onRemove={() => removeDeduction(editingDeduction)}
					onClose={() => setEditingDeduction(null)}
				/>
			) : null}
		</FormPage>
	)
}

interface ItemRowProps {
	line: LineState
	number: number
	first: boolean
	vatIncluded: boolean
	hasVat: boolean
	disabled: boolean
	onPress: () => void
}

function ItemRow({ line, number, first, vatIncluded, hasVat, disabled, onPress }: ItemRowProps) {
	const values = lineValues(line, vatIncluded)
	const taxable = lineTaxable(values)
	const gross = round2(taxable + lineVat(taxable, values.tax_percent))
	const details = [
		`${formatNumber(values.quantity)} × ${formatAmount(values.unit_price)}`,
		values.discount_percent > 0 ? `${formatNumber(values.discount_percent)}% discount` : "",
		values.tax_percent > 0 ? `VAT ${values.tax_percent}%` : hasVat ? "VAT not included" : "VAT 0%",
	]
	return (
		<Pressable accessibilityRole="button" accessibilityHint="Edit this item" disabled={disabled} onPress={onPress} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, minHeight: 56, borderTopWidth: first ? 0 : 1, borderTopColor: colors.line, opacity: pressed ? 0.6 : 1 })}>
			<View style={{ flex: 1 }}>
				<Txt v="strong" numberOfLines={3} style={{ lineHeight: 20 }} color={line.description.trim() ? colors.ink : colors.danger}>
					{`${number}. ${line.description.trim() || "No description"}`}
				</Txt>
				<Txt v="caption" style={{ marginTop: 2 }}>
					{details.filter(Boolean).join(" · ")}
				</Txt>
			</View>
			<Txt v="amountS">{formatMoney(gross)}</Txt>
			<Icon name="right" size={16} color={colors.textMuted} />
		</Pressable>
	)
}

interface DeductionRowProps {
	deduction: DeductionState
	number: number
	first: boolean
	disabled: boolean
	onPress: () => void
}

function DeductionRow({ deduction, number, first, disabled, onPress }: DeductionRowProps) {
	return (
		<Pressable accessibilityRole="button" accessibilityHint="Edit this deduction" disabled={disabled} onPress={onPress} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, minHeight: 56, borderTopWidth: first ? 0 : 1, borderTopColor: colors.line, opacity: pressed ? 0.6 : 1 })}>
			<Txt v="strong" numberOfLines={3} style={{ flex: 1, lineHeight: 20 }}>
				{`${number}. ${deduction.description}`}
			</Txt>
			<Txt v="amountS">{`− ${formatMoney(Number(deduction.amount))}`}</Txt>
			<Icon name="right" size={16} color={colors.textMuted} />
		</Pressable>
	)
}
