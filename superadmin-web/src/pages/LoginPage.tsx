import { useState, type FormEvent } from "react"
import { Navigate, useLocation, useNavigate } from "react-router-dom"
import logo from "../assets/transport-logo.png"
import { useSession } from "../auth/session"
import { errorMessage } from "../api/client"
import { SuperAdminIcon } from "../kit/components/SuperAdminIcon"
import { EMAIL } from "./validation"

/** The console's own sign-in: the centred card of every CloudHouse super admin. Business users are refused here. */
export function LoginPage() {
	const { admin, signIn, notice, clearNotice } = useSession()
	const navigate = useNavigate()
	const location = useLocation()
	const [email, setEmail] = useState("")
	const [password, setPassword] = useState("")
	const [shown, setShown] = useState(false)
	const [errors, setErrors] = useState<{ email?: string; password?: string }>({})
	const [error, setError] = useState("")
	const [busy, setBusy] = useState(false)
	if (admin) return <Navigate to="/" replace />

	const submit = async (event: FormEvent) => {
		event.preventDefault()
		const next: typeof errors = {}
		if (!EMAIL.test(email.trim())) next.email = "Enter your email address"
		if (!password) next.password = "Enter your password"
		setErrors(next)
		if (Object.keys(next).length) return
		setBusy(true)
		setError("")
		clearNotice()
		try {
			await signIn(email.trim(), password)
			const from = (location.state as { from?: string } | null)?.from
			navigate(from && from !== "/login" ? from : "/", { replace: true })
		} catch (err) {
			setError(errorMessage(err, "Could not sign you in, please try again"))
			setBusy(false)
		}
	}

	return (
		<div className="sa-login">
			<form className="sa-login-card" onSubmit={submit} noValidate>
				<div className="sa-login-head">
					<img className="transport-logo" src={logo} alt="CloudHouse Transport" draggable={false} />
					<h1>Welcome back</h1>
					<p>Sign in to the CloudHouse Transport superadmin console</p>
				</div>
				{notice && (
					<p className="sa-login-notice" role="status">
						{notice}
					</p>
				)}
				<label className="sa-login-field">
					<span>Email</span>
					<div className="sa-input-wrap">
						<SuperAdminIcon name="mail" className="sa-input-icon" />
						<input type="text" inputMode="email" autoComplete="username" autoFocus aria-invalid={!!errors.email} value={email} onChange={(event) => setEmail(event.target.value)} />
					</div>
					{errors.email && <span className="sa-error">{errors.email}</span>}
				</label>
				<label className="sa-login-field">
					<span>Password</span>
					<div className="sa-input-wrap has-toggle">
						<SuperAdminIcon name="lock" className="sa-input-icon" />
						<input
							type={shown ? "text" : "password"}
							autoComplete="current-password"
							aria-invalid={!!errors.password}
							value={password}
							onChange={(event) => setPassword(event.target.value)}
						/>
						<button type="button" className="sa-eye" onClick={() => setShown((current) => !current)} aria-label={shown ? "Hide password" : "Show password"}>
							<SuperAdminIcon name={shown ? "eyeOff" : "eye"} className="" />
						</button>
					</div>
					{errors.password && <span className="sa-error">{errors.password}</span>}
				</label>
				{error && (
					<p className="sa-error" role="alert">
						{error}
					</p>
				)}
				<button type="submit" disabled={busy}>
					{busy ? "Signing in…" : "Sign in"}
				</button>
			</form>
			<p className="sa-login-foot">CloudHouse Technologies</p>
		</div>
	)
}
