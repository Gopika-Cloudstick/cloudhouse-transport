import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { platformApi } from "../../api/platform"
import { errorMessage } from "../../api/client"
import { toast } from "../../ui/toast"
import type { Business } from "../../api/types"
import { Alert, Loading } from "../../ui/Feedback"

export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"]
export const LOGO_MAX_BYTES = 1024 * 1024

/** Checks a chosen logo file before upload (the server checks again from the file contents). */
export function logoProblem(file: File): string {
	if (!LOGO_TYPES.includes(file.type)) return "Use a PNG, JPEG or WEBP image"
	if (file.size > LOGO_MAX_BYTES) return "The logo can be up to 1 MB"
	if (file.size === 0) return "The file is empty"
	return ""
}

export function BrandingTab({ business }: { business: Business }) {
	const queryClient = useQueryClient()
	const [file, setFile] = useState<File | null>(null)
	const [problem, setProblem] = useState("")
	const [preview, setPreview] = useState<string | null>(null)
	const logo = useQuery({
		queryKey: ["logo", business.id, business.logo_updated_at],
		queryFn: () => platformApi.logoBlob(business.id),
		enabled: !!business.logo_updated_at,
	})
	useEffect(() => {
		const blob = file ?? logo.data ?? null
		if (!blob) {
			setPreview(null)
			return
		}
		const url = URL.createObjectURL(blob)
		setPreview(url)
		return () => URL.revokeObjectURL(url)
	}, [file, logo.data])
	const refresh = () => {
		queryClient.invalidateQueries({ queryKey: ["business", business.id] })
		queryClient.invalidateQueries({ queryKey: ["audit"] })
	}
	const upload = useMutation({
		mutationFn: (f: File) => platformApi.uploadLogo(business.id, f),
		onSuccess: () => {
			toast.success("Logo saved")
			setFile(null)
			refresh()
		},
	})
	const remove = useMutation({
		mutationFn: () => platformApi.removeLogo(business.id),
		onSuccess: () => {
			toast.success("Logo removed")
			refresh()
		},
	})
	return (
		<div className="sa-panel" style={{ maxWidth: 620 }}>
			<h3>Logo</h3>
			<p className="sa-hint">Printed at the top of this business's invoices. PNG, JPEG or WEBP, up to 1 MB. A wide logo on a white background prints best.</p>
			{(upload.isError || remove.isError) && <Alert kind="error">{errorMessage(upload.error ?? remove.error)}</Alert>}
			{problem && <Alert kind="error">{problem}</Alert>}
			<div className="logo-preview" style={{ marginBottom: 14 }}>
				{logo.isFetching && !file ? <Loading label="Loading" /> : preview ? <img src={preview} alt={`${business.name} logo`} /> : <span className="sa-hint">No logo</span>}
			</div>
			<div className="sa-field">
				<label htmlFor="logo-file">Choose a logo</label>
				<input
					id="logo-file"
					type="file"
					accept={LOGO_TYPES.join(",")}
					onChange={(e) => {
						const chosen = e.target.files?.[0] ?? null
						const found = chosen ? logoProblem(chosen) : ""
						setProblem(found)
						setFile(found ? null : chosen)
						upload.reset()
						remove.reset()
					}}
				/>
			</div>
			<div className="sa-panel-actions">
				<button type="button" className="sa-btn primary" disabled={!file || upload.isPending} aria-busy={upload.isPending} onClick={() => file && upload.mutate(file)}>
					{upload.isPending ? "Working…" : "Save logo"}
				</button>
				{business.logo_updated_at && (
					<button type="button" className="sa-btn danger" disabled={remove.isPending} aria-busy={remove.isPending} onClick={() => remove.mutate()}>
						{remove.isPending ? "Working…" : "Remove logo"}
					</button>
				)}
			</div>
		</div>
	)
}
