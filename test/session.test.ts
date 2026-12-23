import { tokenHolder, tokenLifetime } from "@/core/http/token"
import { authService } from "@/core/services/authService"
import { locale } from "@/core/locale"
import { cacheBuster, refreshSession, signIn, signInWithSupportCode, signOut, startSession } from "@/features/auth/session"
import { queryClient } from "@/hooks/query-client"
import { sessionStorage } from "@/storage/session-storage"
import { filterSet } from "@/store/filters-slice"
import { store } from "@/store/store"

jest.mock("@/core/services/authService", () => ({ authService: { login: jest.fn(), session: jest.fn(), changePassword: jest.fn(), supportLogin: jest.fn(), endSupportSession: jest.fn() } }))
jest.mock("@/storage/files", () => ({ clearTemporaryFiles: jest.fn() }))

const business = (id: number, currency = "AED", timezone = "Asia/Dubai") => ({ id, name: "B" + id, code: "b" + id, status: "active", currency, currency_decimals: 2, timezone, tax_label: "VAT", tax_id_label: "TRN", logo_updated_at: null })
const user = (id: number, businessId = 1) => ({ id, name: "User " + id, email: `user${id}@example.com`, role: "mechanic", permissions: [], business: business(businessId) })
const makeToken = (id: number, hours = 12) => "h." + btoa(JSON.stringify({ user_id: id, iat: 1000, exp: 1000 + hours * 3600 })) + ".s"
const login = async (id: number) => {
	jest.mocked(authService.login).mockResolvedValue({ token: makeToken(id), user: user(id) })
	await signIn({ email: "x@example.com", password: "Secret123" })
}
const auth = () => store.getState().auth

beforeEach(async () => {
	jest.mocked(authService.session).mockImplementation(async (id) => user(id))
	await startSession()
	await signOut()
})
afterAll(() => signOut())

describe("session", () => {
	it("reads the token's lifetime from its own times", () => {
		expect(tokenLifetime(makeToken(1, 3))).toBe(3 * 3600 * 1000)
		expect(tokenLifetime("unreadable")).toBe(12 * 3600 * 1000)
	})
	it("continues after the app was closed", async () => {
		await login(1)
		tokenHolder.set(null)
		await startSession()
		expect(auth()).toMatchObject({ status: "signedIn", locked: false, user: { id: 1 } })
		expect(tokenHolder.get()).toBe(makeToken(1))
	})
	it("does not continue an expired session", async () => {
		await sessionStorage.write({ token: makeToken(1), user: user(1), expiresAt: Date.now() - 1 })
		await startSession()
		expect(auth().status).toBe("signedOut")
		expect(await sessionStorage.read()).toBeNull()
	})
	it("locks on a refused token and keeps everything for the same user", async () => {
		await login(1)
		queryClient.setQueryData(["invoices", 1], "kept")
		store.dispatch(filterSet({ key: "invoices:status", value: "paid" }))
		tokenHolder.reportUnauthorized(makeToken(1))
		expect(auth()).toMatchObject({ status: "signedIn", locked: true })
		expect(tokenHolder.get()).toBeNull()
		await login(1)
		expect(auth().locked).toBe(false)
		expect(queryClient.getQueryData(["invoices", 1])).toBe("kept")
		expect(store.getState().filters["invoices:status"]).toBe("paid")
	})
	it("does not write the data back after signing out while a save is pending", async () => {
		const { createMMKV } = jest.requireMock<{ createMMKV: (o: { id: string }) => { getString: (k: string) => unknown } }>("react-native-mmkv")
		const saved = () => String(createMMKV({ id: "cloudhouse.cache" }).getString("queries") ?? "")
		await login(1)
		queryClient.setQueryData(["invoices", 1], "secret-of-user-1")
		await signOut()
		await new Promise((resolve) => setTimeout(resolve, 2300))
		expect(saved()).not.toContain("secret-of-user-1")
	})
	it("erases everything when someone else signs in", async () => {
		await login(1)
		queryClient.setQueryData(["invoices", 1], "secret")
		store.dispatch(filterSet({ key: "invoices:status", value: "paid" }))
		tokenHolder.reportUnauthorized(makeToken(1))
		await login(2)
		expect(auth()).toMatchObject({ status: "signedIn", locked: false, user: { id: 2 } })
		expect(queryClient.getQueryData(["invoices", 1])).toBeUndefined()
		expect(store.getState().filters).toEqual({})
	})
	it("erases everything when another account with the same id signs in (another server or database)", async () => {
		await login(1)
		queryClient.setQueryData(["invoices", 1], "old server")
		store.dispatch(filterSet({ key: "invoices:status", value: "paid" }))
		tokenHolder.reportUnauthorized(makeToken(1))
		jest.mocked(authService.login).mockResolvedValue({ token: makeToken(1), user: { ...user(1), email: "admin@other-server.test" } })
		await signIn({ email: "admin@other-server.test", password: "Secret123" })
		expect(auth()).toMatchObject({ status: "signedIn", locked: false, user: { id: 1, email: "admin@other-server.test" } })
		expect(queryClient.getQueryData(["invoices", 1])).toBeUndefined()
		expect(store.getState().filters).toEqual({})
	})
	it("keeps each business's saved data apart", () => {
		expect(cacheBuster(user(1, 1))).not.toBe(cacheBuster(user(1, 2)))
		expect(cacheBuster(user(1, 1))).toBe("v3:1:1:user1@example.com")
	})
	it("erases everything when the same account signs in to another business", async () => {
		await login(1)
		queryClient.setQueryData(["invoices", 1], "business one")
		tokenHolder.reportUnauthorized(makeToken(1))
		jest.mocked(authService.login).mockResolvedValue({ token: makeToken(1), user: user(1, 2) })
		await signIn({ email: "user1@example.com", password: "Secret123" })
		expect(auth()).toMatchObject({ status: "signedIn", locked: false, user: { id: 1, business: { id: 2 } } })
		expect(queryClient.getQueryData(["invoices", 1])).toBeUndefined()
	})
	it("takes the business's currency and time zone from the session, and drops them on sign-out", async () => {
		jest.mocked(authService.login).mockResolvedValue({ token: makeToken(3), user: { ...user(3), business: business(5, "SAR", "Asia/Riyadh") } })
		await signIn({ email: "user3@example.com", password: "Secret123" })
		expect(locale()).toMatchObject({ currency: "SAR", timezone: "Asia/Riyadh" })
		jest.mocked(authService.session).mockResolvedValue({ ...user(3), business: business(5, "QAR", "Asia/Qatar") })
		await refreshSession()
		expect(locale()).toMatchObject({ currency: "QAR", timezone: "Asia/Qatar" })
		await signOut()
		expect(locale().currency).toBe("AED")
	})
	it("signs out when the server reports the user in another business", async () => {
		await login(1)
		queryClient.setQueryData(["invoices", 1], "business one")
		jest.mocked(authService.session).mockResolvedValue(user(1, 9))
		await refreshSession()
		expect(auth().status).toBe("signedOut")
		expect(queryClient.getQueryData(["invoices", 1])).toBeUndefined()
	})
	it("starts a support session clean, keeps its saved data apart, and ends it on the server at sign-out", async () => {
		await login(1)
		queryClient.setQueryData(["invoices", 1], "the member's own data")
		const support = { ...user(1), impersonation: { id: 77, admin_name: "Ops", admin_email: "ops@cloudhouse.test", mode: "read" as const, expires_at: "2026-12-22T11:00:00Z" } }
		jest.mocked(authService.supportLogin).mockResolvedValue({ token: makeToken(1, 1), user: support })
		await signInWithSupportCode(" ABCD2345 ")
		expect(authService.supportLogin).toHaveBeenCalledWith("ABCD2345")
		expect(auth()).toMatchObject({ status: "signedIn", locked: false, user: { impersonation: { id: 77 } } })
		expect(queryClient.getQueryData(["invoices", 1])).toBeUndefined()
		expect(cacheBuster(support)).not.toBe(cacheBuster(user(1)))
		jest.mocked(authService.endSupportSession).mockClear()
		await signOut()
		expect(authService.endSupportSession).toHaveBeenCalledWith(1)
		expect(auth().status).toBe("signedOut")
	})
	it("signs a support session out when its token is refused, instead of offering to sign in again", async () => {
		const support = { ...user(1), impersonation: { id: 78, admin_name: "Ops", admin_email: "ops@cloudhouse.test", mode: "read" as const, expires_at: "2026-12-22T11:00:00Z" } }
		jest.mocked(authService.supportLogin).mockResolvedValue({ token: makeToken(1, 1), user: support })
		await signInWithSupportCode("ABCD2345")
		queryClient.setQueryData(["customers", 1], "seen in support")
		tokenHolder.reportUnauthorized(makeToken(1, 1))
		await new Promise((resolve) => setTimeout(resolve, 0))
		expect(auth()).toEqual({ status: "signedOut", user: null, locked: false })
		expect(queryClient.getQueryData(["customers", 1])).toBeUndefined()
	})
	it("never continues a normal session with a support sign-in, or the other way round", async () => {
		const support = { ...user(1), impersonation: { id: 79, admin_name: "Ops", admin_email: "ops@cloudhouse.test", mode: "read" as const, expires_at: "2026-12-22T11:00:00Z" } }
		jest.mocked(authService.supportLogin).mockResolvedValue({ token: makeToken(1, 1), user: support })
		await signInWithSupportCode("ABCD2345")
		queryClient.setQueryData(["invoices", 1], "support view")
		await login(1)
		expect(auth().user?.impersonation).toBeUndefined()
		expect(queryClient.getQueryData(["invoices", 1])).toBeUndefined()
	})
	it("ignores a refusal that belongs to an older session", async () => {
		await login(1)
		tokenHolder.reportUnauthorized("older.token")
		expect(auth().locked).toBe(false)
	})
	it("leaves nothing behind after signing out", async () => {
		await login(1)
		queryClient.setQueryData(["customers", 1], "secret")
		await signOut()
		expect(auth()).toEqual({ status: "signedOut", user: null, locked: false })
		expect(queryClient.getQueryData(["customers", 1])).toBeUndefined()
		expect(await sessionStorage.read()).toBeNull()
		expect(tokenHolder.get()).toBeNull()
	})
})
