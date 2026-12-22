import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import { Alert, ErrorState, Loading } from "../../ui/Feedback"
import { Button } from "../../ui/Form"
import { ModulePicker } from "../ModulePicker"

export function ModulesTab({ businessId }: { businessId: number }) {
	const queryClient = useQueryClient()
	const query = useQuery({ queryKey: ["modules", businessId], queryFn: () => platformApi.modules(businessId) })
	const [selected, setSelected] = useState<string[]>([])
	useEffect(() => {
		if (query.data) setSelected(query.data.filter((m) => m.enabled).map((m) => m.key))
	}, [query.data])
	const save = useMutation({
		mutationFn: () => platformApi.updateModules(businessId, selected),
		onSuccess: (saved) => {
			queryClient.setQueryData(["modules", businessId], saved)
			queryClient.invalidateQueries({ queryKey: ["business", businessId] })
			queryClient.invalidateQueries({ queryKey: ["audit"] })
		},
	})
	if (query.isPending) return <Loading label="Loading modules" />
	if (query.isError) return <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
	const current = query.data.filter((m) => m.enabled).map((m) => m.key)
	const changed = current.join(",") !== selected.join(",")
	return (
		<section className="card" style={{ maxWidth: 720 }}>
			<h2>Modules</h2>
			<p className="muted small">
				Turning a module off hides it in the app and blocks its server functions for this business at once. Its data is never deleted; turning it on again brings everything back.
			</p>
			{save.isSuccess && !changed && <Alert kind="success">Modules saved</Alert>}
			{save.isError && <Alert kind="error">{errorMessage(save.error)}</Alert>}
			<ModulePicker catalog={query.data} selected={selected} onChange={setSelected} />
			<div className="actions" style={{ marginTop: 14 }}>
				<Button disabled={!changed} busy={save.isPending} onClick={() => save.mutate()}>
					Save modules
				</Button>
				{changed && (
					<Button kind="secondary" onClick={() => setSelected(current)}>
						Undo changes
					</Button>
				)}
			</div>
		</section>
	)
}
