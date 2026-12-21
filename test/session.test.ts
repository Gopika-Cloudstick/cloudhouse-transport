import { tokenHolder, tokenLifetime } from "@/core/http/token"
import { authService } from "@/core/services/authService"
import { signIn, signOut, startSession } from "@/features/auth/session"
import { queryClient } from "@/hooks/query-client"
import { sessionStorage } from "@/storage/session-storage"
import { filterSet } from "@/store/filters-slice"
import { store } from "@/store/store"

jest.mock("@/core/services/authService", () => ({ authService: { login: jest.fn(), session: jest.fn(), changePassword: jest.fn() } }))
jest.mock("@/storage/files", () => ({ clearTemporaryFiles: jest.fn() }))

const user = (id: number) => ({ id, name: "User " + id, email: `user${id}@example.com`, role: "admin", permissions: [] })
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
