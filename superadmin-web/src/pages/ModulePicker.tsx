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

export function ModulePicker({ catalog, selected, onChange, disabled }: { catalog: ModuleState[]; selected: string[]; onChange: (next: string[]) => void; disabled?: boolean }) {
	const names = new Map(catalog.map((m) => [m.key, m.name]))
	return (
		<div>
			{catalog.map((module) => {
				const checked = module.core || selected.includes(module.key)
				return (
					<label className="checkbox" key={module.key}>
						<input
							type="checkbox"
							checked={checked}
							disabled={disabled || module.core}
							onChange={(e) => onChange(nextModuleSelection(catalog, selected, module.key, e.target.checked))}
						/>
						<span>
							<strong>{module.name}</strong>
							{module.core && <span className="muted small"> · always on</span>}
							<small>{module.description}</small>
							{module.depends_on.length > 0 && <small>Needs: {module.depends_on.map((k) => names.get(k) ?? k).join(", ")}</small>}
						</span>
					</label>
				)
			})}
		</div>
	)
}
