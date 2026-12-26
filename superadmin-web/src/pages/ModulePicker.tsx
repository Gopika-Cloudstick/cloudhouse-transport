import type { ModuleState } from "../api/types"

/** Turns modules on and off. Core modules stay on; a module cannot be on without the modules it depends on. */
export function nextModuleSelection(catalog: ModuleState[], selected: string[], key: string, on: boolean): string[] {
	const set = new Set(selected)
	const byKey = new Map(catalog.map((m) => [m.key, m]))
	const enable = (k: string) => {
		if (set.has(k)) return
		set.add(k)
		byKey.get(k)?.depends_on.forEach(enable)
	}
	const disable = (k: string) => {
		if (byKey.get(k)?.core) return
		set.delete(k)
		catalog.filter((m) => m.depends_on.includes(k)).forEach((m) => disable(m.key))
	}
	if (on) enable(key)
	else disable(key)
	catalog.filter((m) => m.core).forEach((m) => set.add(m.key))
	return catalog.filter((m) => set.has(m.key)).map((m) => m.key)
}

/** The modules as the POS console lists sections: one kit check row each (name, then what it does and what it needs).
 * Modules every business always has are not listed; one line names them. */
export function ModulePicker({ catalog, selected, onChange, disabled }: { catalog: ModuleState[]; selected: string[]; onChange: (next: string[]) => void; disabled?: boolean }) {
	const names = new Map(catalog.map((m) => [m.key, m.name]))
	const core = catalog.filter((m) => m.core)
	return (
		<div>
			{catalog
				.filter((module) => !module.core)
				.map((module) => {
					const sub = [module.description, module.depends_on.length > 0 ? `Needs: ${module.depends_on.map((k) => names.get(k) ?? k).join(", ")}` : ""].filter(Boolean).join(" · ")
					return (
						<label className={`sa-check${disabled ? " locked" : ""}`} key={module.key}>
							<input
								type="checkbox"
								checked={selected.includes(module.key)}
								disabled={disabled}
								onChange={(e) => onChange(nextModuleSelection(catalog, selected, module.key, e.target.checked))}
							/>
							<span>
								{module.name}
								{sub && <span className="sa-check-sub">{sub}</span>}
							</span>
						</label>
					)
				})}
			{core.length > 0 && <p className="sa-hint">Always on: {core.map((m) => m.name).join(", ")}.</p>}
		</div>
	)
}
