import { useState, type ReactNode } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import { toast } from "../../ui/toast"
import type { Business, ModuleState } from "../../api/types"
import { Modal } from "../../ui/Dialogs"
import { nextModuleSelection } from "../ModulePicker"

/** "Features", as in the POS console: the business's modules as switches, each saved the moment it is flipped (no need
 * to open the whole editor). Turning one on also turns on what it needs; turning one off also turns off what needs it.
 * Turning a module off hides it in the app but never deletes its data. */
export function FeaturesDialog({ business, modules: initial, onClose }: { business: Business; modules: ModuleState[]; onClose: () => void }) {
	const queryClient = useQueryClient()
	const [modules, setModules] = useState(initial)
	const [saving, setSaving] = useState<string | null>(null)
	const [error, setError] = useState("")
	const enabled = modules.filter((m) => m.enabled || m.core).map((m) => m.key)
	const names = new Map(modules.map((m) => [m.key, m.name]))

	const flip = async (module: ModuleState, on: boolean) => {
		const next = nextModuleSelection(modules, enabled, module.key, on)
		const before = modules
		setModules(modules.map((m) => ({ ...m, enabled: m.core || next.includes(m.key) })))
		setSaving(module.key)
		setError("")
		try {
			setModules(await platformApi.updateModules(business.id, next))
			toast.success(`${module.name} ${on ? "on" : "off"}: saved`)
			for (const key of [["business", business.id], ["modules", business.id], ["audit"]]) queryClient.invalidateQueries({ queryKey: key })
		} catch (err) {
			setModules(before)
			setError(errorMessage(err))
		} finally {
			setSaving(null)
		}
	}

	return (
		<Modal
			wide
			title={`Features — ${business.name}`}
			onClose={onClose}
			foot={
				<>
					<span className="sa-foot-spacer" />
					<button type="button" className="sa-btn primary" onClick={onClose}>
						Done
					</button>
				</>
			}
		>
			<Group title="Modules">
				{modules
					.filter((m) => !m.core)
					.map((m) => (
						<SwitchRow
							key={m.key}
							label={m.name}
							hint={[m.description, m.depends_on.length ? `Needs: ${m.depends_on.map((k) => names.get(k) ?? k).join(", ")}` : ""].filter(Boolean).join(" · ")}
							on={m.enabled}
							disabled={saving !== null}
							onChange={(on) => void flip(m, on)}
						/>
					))}
			</Group>
			<Group single title="Always on">
				<p className="sa-hint" style={{ padding: "6px 0 10px", margin: 0 }}>
					{modules
						.filter((m) => m.core)
						.map((m) => m.name)
						.join(", ") || "—"}
				</p>
			</Group>
			{error && (
				<p className="sa-error" role="alert">
					{error}
				</p>
			)}
		</Modal>
	)
}

// The POS Features dialog's group box and switch row (BusinessFeaturesDialog), drawn the same way.
function Group({ title, single, children }: { title: string; single?: boolean; children: ReactNode }) {
	return (
		<div style={{ marginBottom: 14, padding: "12px 16px 4px", border: "1px solid var(--sa-line)", borderRadius: "var(--sa-radius)", background: "var(--sa-bg)" }}>
			<div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--sa-brand-deep)", marginBottom: 4 }}>{title}</div>
			{single ? children : <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", columnGap: 28 }}>{children}</div>}
		</div>
	)
}

function SwitchRow({ label, hint, on, disabled, onChange }: { label: string; hint: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
	return (
		<label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "8px 0", borderBottom: "1px solid var(--sa-line)", cursor: "pointer" }}>
			<span title={hint || undefined} style={{ fontSize: 13, fontWeight: 400, color: "var(--sa-ink)" }}>
				{label}
			</span>
			<span className="sa-toggle">
				<input type="checkbox" checked={on} disabled={disabled} onChange={(event) => onChange(event.target.checked)} aria-label={label} />
				<span className="sa-toggle-track">
					<span className="sa-toggle-thumb" />
				</span>
			</span>
		</label>
	)
}
