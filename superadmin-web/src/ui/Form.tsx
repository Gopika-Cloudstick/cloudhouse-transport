import { useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react"
import { Select, type SelectOption } from "../kit/components/Select"

// Fields and buttons drawn with the console kit's classes (.sa-field, .sa-hint, .sa-error, .sa-btn), so every
// Transport form looks like the rest of the CloudHouse super admin. The kit styles the controls themselves.

interface FieldProps {
	label: string
	error?: string
	hint?: ReactNode
	required?: boolean
}

function FieldFrame({ id, label, error, hint, required, children }: FieldProps & { id: string; children: ReactNode }) {
	return (
		<div className={`sa-field${error ? " has-err" : ""}`}>
			<label htmlFor={id}>
				{label}
				{required && (
					<span className="required" aria-hidden="true">
						{" "}
						*
					</span>
				)}
			</label>
			{children}
			{hint && !error && <span className="sa-hint">{hint}</span>}
			{error && (
				<span id={`${id}-error`} className="sa-error">
					{error}
				</span>
			)}
		</div>
	)
}

export function TextField({ label, error, hint, required, ...input }: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
	const id = useId()
	return (
		<FieldFrame id={id} label={label} error={error} hint={hint} required={required}>
			<input id={id} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} required={required} {...input} />
		</FieldFrame>
	)
}

export function TextArea({ label, error, hint, required, ...input }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
	const id = useId()
	return (
		<FieldFrame id={id} label={label} error={error} hint={hint} required={required}>
			<textarea id={id} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} required={required} {...input} />
		</FieldFrame>
	)
}

/** A dropdown drawn by the kit's themed Select, as every POS console dropdown (its list is styled too, unlike a native
 * select's, whose popup the operating system draws). */
export function KitSelectField({
	label,
	error,
	hint,
	required,
	options,
	value,
	onChange,
	searchable,
	disabled,
}: FieldProps & { options: SelectOption[]; value: string; onChange: (value: string) => void; searchable?: boolean; disabled?: boolean }) {
	const id = useId()
	return (
		<FieldFrame id={id} label={label} error={error} hint={hint} required={required}>
			<Select value={value} onChange={onChange} options={options} ariaLabel={label} {...(searchable ? { searchable } : {})} {...(disabled ? { disabled } : {})} />
		</FieldFrame>
	)
}

const KIND_CLASS = { primary: "sa-btn primary", secondary: "sa-btn", danger: "sa-btn danger", ghost: "sa-link-btn" } as const

export function Button({
	kind = "primary",
	busy,
	children,
	className,
	...button
}: { kind?: keyof typeof KIND_CLASS; busy?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
	// disabled comes after the spread: a caller's own disabled must not re-enable the button while it is busy
	return (
		<button type="button" className={`${KIND_CLASS[kind]}${className ? ` ${className}` : ""}`} aria-busy={busy} {...button} disabled={busy || button.disabled}>
			{busy && <span className="sa-btn-spin" aria-hidden="true" />}
			{children}
		</button>
	)
}
