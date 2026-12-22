import { useState } from "react"
import { View } from "react-native"

import { PERMISSIONS } from "@/core/permissions"
import { checkPayment, defaultPaymentDate, earliestPaymentDate, paymentMath, paymentResultText } from "@/core/rules/payment-rules"
import type { PaymentField, PaymentType } from "@/core/rules/payment-rules"
import { invoiceService } from "@/core/services/invoiceService"
import { paymentService } from "@/core/services/paymentService"
import { BANK_PAYMENT_MODES, PAYMENT_MODES } from "@/core/types/api-types"
import type { PaymentMode } from "@/core/types/api-types"
import type { Invoice } from "@/core/types/invoice-types"
import { confirmAction } from "@/core/utils/confirm"
import { getErrorMessage } from "@/core/utils/error"
import { customerLabel, formatAmount, formatMoney, todayInput, withCurrency } from "@/core/utils/format"
import { invoiceBalance } from "@/core/utils/invoice-balance"
import { round2 } from "@/core/utils/invoice-calc"
import { showToast } from "@/core/utils/toast"
import type { FormErrors } from "@/core/utils/validation"
import { BankField } from "@/features/banks/bank-field"
import { refreshAfter } from "@/hooks/query-client"
import { useSave } from "@/hooks/use-form-save"
import { usePermission, useUserId } from "@/hooks/use-session"
import { colors } from "@/theme/theme"
import { Button, Segmented, SwitchRow, TileChoices } from "@/ui/controls"
import { DateField, Field, NumberField, TextField } from "@/ui/fields"
import { HeroAmount, HeroCard } from "@/ui/hero"
import { Icon } from "@/ui/icon"
import type { IconName } from "@/ui/icon"
import { Notice } from "@/ui/layout"
import { Sheet } from "@/ui/sheet"
import { Txt } from "@/ui/text"

const TYPES: { value: PaymentType; label: string }[] = [
	{ value: "full", label: "Full payment" },
	{ value: "partial", label: "Partial payment" },
]
const MODES = PAYMENT_MODES.map((mode) => ({ value: mode, label: mode }))
const MODE_ICONS: Record<PaymentMode, IconName> = { Cash: "cash", UPI: "upi", Card: "card", "Bank Transfer": "bank" }

export function PaymentSheet({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
	const userId = useUserId()
	const mayClose = usePermission(PERMISSIONS.invoiceManage)
	// the figures stay as they were when the sheet opened, also when the invoice reloads behind it
	const [start] = useState(() => ({ paid: invoice.paid_amount, balance: invoiceBalance(invoice) }))
	const { balance } = start
	const [type, setType] = useState<PaymentType>("full")
	const [amount, setAmount] = useState("")
	const [closeAfter, setCloseAfter] = useState(false)
	const [mode, setMode] = useState<PaymentMode>("Bank Transfer")
	const [paidOn, setPaidOn] = useState(() => defaultPaymentDate(invoice.issue_date))
	const [bankName, setBankName] = useState("")
	const [reference, setReference] = useState("")
	const [notes, setNotes] = useState("")
	const [errors, setErrors] = useState<FormErrors<PaymentField>>({})
	const [checking, setChecking] = useState(false)
	const { saving, error, unconfirmed, save, reset, setError } = useSave()

	const math = paymentMath(type, amount, balance, mayClose)
	const willClose = math.canClose && closeAfter
	const hasBank = BANK_PAYMENT_MODES.includes(mode)
	const changed = type === "partial" || mode !== "Bank Transfer" || bankName !== "" || reference !== "" || notes !== ""

	const close = async () => {
		if (changed && !(await confirmAction({ title: "Discard payment?", message: "This payment has not been recorded.", confirmLabel: "Discard", cancelLabel: "Keep editing", danger: true }))) return
		onClose()
	}

	const submit = async () => {
		const found = checkPayment(type, amount, balance, paidOn, invoice.issue_date)
		setErrors(found)
		if (Object.keys(found).length > 0) return
		const paidText = formatMoney(math.value)
		const about = `for invoice ${invoice.invoice_number} (${customerLabel(invoice.customer)})`
		const done = await save(async () => {
			await paymentService.create(userId, invoice.id, { amount: math.value, paid_on: paidOn, mode, bank_name: hasBank ? bankName : "", reference: reference.trim(), notes: notes.trim() })
			if (!willClose) return showToast(`${math.clearsInvoice ? "Payment" : "Partial payment"} of ${paidText} recorded ${about}${math.clearsInvoice ? ". Invoice is fully paid" : ""}`)
			try {
				await invoiceService.close(userId, invoice.id, "")
				showToast(`Payment of ${paidText} recorded ${about}. Invoice closed`)
			} catch (problem) {
				showToast(`Payment of ${paidText} recorded ${about}, but the invoice could not be closed: ${getErrorMessage(problem)}`, "error")
			}
		}, true)
		void refreshAfter("invoices")
		if (done) onClose()
	}

	/** No answer came back for the payment: look at the invoice to see whether it was recorded. */
	const check = async () => {
		setChecking(true)
		try {
			const fresh = await invoiceService.getById(userId, invoice.id)
			void refreshAfter("invoices")
			if (round2(fresh.paid_amount - start.paid) >= math.value) {
				showToast(`Payment of ${formatMoney(math.value)} was recorded for invoice ${invoice.invoice_number}`)
				return onClose()
			}
			reset()
			showToast("The payment was not recorded. You can record it now", "error")
		} catch (problem) {
			setError(getErrorMessage(problem))
		} finally {
			setChecking(false)
		}
	}

	const locked = saving || unconfirmed
	return (
		<Sheet
			title="Record payment"
			onClose={() => void close()}
			locked={saving}
			footer={
				<Button
					label={saving ? "Saving…" : willClose ? "Save & close invoice" : math.value > 0 && !math.exceedsBalance ? `Record payment · ${formatMoney(math.value)}` : "Record payment"}
					busy={saving}
					disabled={unconfirmed || math.exceedsBalance}
					onPress={() => void submit()}
				/>
			}
		>
			<Txt v="muted" numberOfLines={1} style={{ marginTop: -10 }}>
				{`${invoice.invoice_number} · ${customerLabel(invoice.customer)}`}
			</Txt>
			<HeroCard>
				<Txt v="muted" color={colors.onInkMuted}>
					Balance due
				</Txt>
				<HeroAmount size="large" whole={formatAmount(balance).split(".")[0]} decimals={formatAmount(balance).split(".")[1]} label={formatMoney(balance)} />
				<Txt v="caption" color={colors.onInkMuted} style={{ marginTop: 12 }}>
					{`Total ${formatAmount(invoice.total)} · Paid ${formatAmount(start.paid)}`}
				</Txt>
			</HeroCard>
			<Segmented
				label="Payment type"
				options={TYPES}
				value={type}
				disabled={locked}
				onChange={(next) => {
					setType(next)
					setAmount("")
					setCloseAfter(false)
					setErrors({})
				}}
			/>
			<View>
				{type === "full" ? (
					<Field label={withCurrency("Amount")}>
						<View accessible accessibilityLabel={`${formatMoney(balance)}, exact balance`} style={{ minHeight: 56, borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.ground, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
							<Txt v="amountL" style={{ fontSize: 22 }}>
								{formatAmount(balance)}
							</Txt>
							<View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
								<Icon name="lock" size={16} color={colors.textMuted} />
								<Txt v="caption">Exact balance</Txt>
							</View>
						</View>
					</Field>
				) : (
					<NumberField
						large
						label={withCurrency("Amount")}
						autoFocus
						value={amount}
						editable={!locked}
						placeholder={`Up to ${formatAmount(balance)}`}
						error={errors.amount ?? (math.exceedsBalance ? `Amount cannot be more than the balance due (${formatMoney(balance)})` : undefined)}
						onChangeText={(value) => {
							setAmount(value)
							setErrors((current) => ({ ...current, amount: undefined }))
						}}
					/>
				)}
				<Txt v="muted" style={{ marginTop: 8 }} accessibilityLiveRegion="polite">
					{paymentResultText(type, math, balance, willClose)}
				</Txt>
			</View>
			<Field label="Payment mode">
				<TileChoices label="Payment mode" options={MODES} icons={MODE_ICONS} value={mode} onChange={setMode} disabled={locked} />
			</Field>
			{hasBank ? <BankField value={bankName} onChange={setBankName} disabled={locked} /> : null}
			<DateField
				label="Date"
				value={paidOn}
				min={earliestPaymentDate(invoice.issue_date)}
				max={todayInput()}
				error={errors.paidOn}
				disabled={locked}
				onChange={(next) => {
					setPaidOn(next)
					setErrors((current) => ({ ...current, paidOn: undefined }))
				}}
			/>
			<TextField label="Reference no." optional value={reference} onChangeText={setReference} editable={!locked} autoCapitalize="characters" autoCorrect={false} />
			<TextField label="Notes" optional multiline value={notes} onChangeText={setNotes} editable={!locked} />
			{math.canClose ? <SwitchRow label="Close invoice after payment" note={`Writes off the remaining ${formatMoney(math.remaining)}`} value={closeAfter} onChange={setCloseAfter} disabled={locked} /> : null}
			{error ? (
				<Notice tone={unconfirmed ? "warning" : "danger"} text={unconfirmed ? `${error}. Check the invoice before recording it again.` : error}>
					{unconfirmed ? <Button small kind="outline" label="Check the invoice" busy={checking} onPress={() => void check()} /> : null}
				</Notice>
			) : null}
		</Sheet>
	)
}
