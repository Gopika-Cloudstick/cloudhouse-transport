import { useMemo, useState, type FormEvent } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import type { BusinessDetail } from "../../api/types"
import { useSession } from "../../auth/session"
import { Alert } from "../../ui/Feedback"
import { Button, SelectField } from "../../ui/Form"
import { timezones } from "../validation"

export function LocaleTab({ detail }: { detail: BusinessDetail }) {
	const { business, stats } = detail
	const { currencies } = useSession()
	const queryClient = useQueryClient()
	const zones = useMemo(() => timezones(), [])
	const [currency, setCurrency] = useState(business.currency)
	const [timezone, setTimezone] = useState(business.timezone)
	const hasMoney = stats.invoices > 0 || stats.expenses > 0
	const save = useMutation({
		mutationFn: () => platformApi.updateLocale(business.id, { currency, timezone }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["business", business.id] })
			queryClient.invalidateQueries({ queryKey: ["audit"] })
		},
	})
	const submit = (event: FormEvent) => {
		event.preventDefault()
		save.mutate()
	}
	return (
		<form className="card" style={{ maxWidth: 620 }} onSubmit={submit} noValidate>
			<h2>Currency and time zone</h2>
			{save.isSuccess && <Alert kind="success">Saved. The app shows the change the next time it loads the business.</Alert>}
			{save.isError && <Alert kind="error">{errorMessage(save.error)}</Alert>}
			<SelectField
				label="Currency"
				value={currency}
				disabled={hasMoney}
				options={(currencies.length ? currencies : [{ code: business.currency, name: business.currency }]).map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` }))}
				onChange={(e) => setCurrency(e.target.value)}
				hint={hasMoney ? "Locked: this business already has invoices or expenses in " + business.currency + "." : "Can be changed until the first invoice or expense."}
			/>
			<SelectField
				label="Time zone"
				value={timezone}
				options={zones.map((z) => ({ value: z, label: z }))}
				onChange={(e) => setTimezone(e.target.value)}
				hint="Decides “today” for due dates, overdue invoices, the year in invoice numbers and dashboard periods. Existing dates are not changed."
			/>
			<Button type="submit" busy={save.isPending} disabled={currency === business.currency && timezone === business.timezone}>
				Save
			</Button>
		</form>
	)
}
