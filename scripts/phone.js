// Runs the app for a real phone (Expo Go) against the local API through a Cloudflare quick tunnel. The tunnel's address
// changes every time it starts, so it is read from cloudflared here and never typed by hand. A running tunnel is reused;
// without one, this starts it.
const { spawn } = require("node:child_process")

const port = process.env.PORT || 8095
// where cloudflared serves its local status page
const STATUS_PORTS = [20241, 20242, 20243, 20244, 20245]

const get = (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(10000) })
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

/** The API address of a running tunnel that reaches this backend, or "". */
async function tunnelAddress() {
	for (const status of STATUS_PORTS) {
		try {
			const { hostname } = await (await get(`http://127.0.0.1:${status}/quicktunnel`)).json()
			if (!hostname) continue
			const address = `https://${hostname}/api/v1`
			// an empty sign-in is refused by the API itself; anything else is another service or a dead tunnel
			const reply = await get(`${address}/login`, { method: "POST" })
			if (reply.status === 400 || reply.status === 401) return address
		} catch {
			// nothing on this port, or the tunnel is not ready yet
		}
	}
	return ""
}

async function main() {
	try {
		await get(`http://localhost:${port}/api/v1/login`, { method: "POST" })
	} catch {
		throw new Error(`The backend is not running on port ${port}. Start it first: cd backend, then go run .`)
	}
	let address = await tunnelAddress()
	if (!address) {
		console.log("Starting a Cloudflare tunnel to the backend…")
		const tunnel = spawn("cloudflared", ["tunnel", "--url", `http://localhost:${port}`], { stdio: "ignore" })
		tunnel.on("error", () => console.error("cloudflared was not found. Install it and try again."))
		process.on("exit", () => tunnel.kill())
		for (let attempt = 0; attempt < 30 && !address; attempt++) {
			await wait(2000)
			address = await tunnelAddress()
		}
		if (!address) throw new Error("The tunnel did not start. Run cloudflared tunnel --url http://localhost:" + port + " to see why.")
	}
	console.log(`The app will use ${address}`)
	// --clear: the address is built into the bundle, so an old cached bundle must not be served
	const app = spawn("npx expo start --go --tunnel --clear", { stdio: "inherit", shell: true, env: { ...process.env, EXPO_PUBLIC_API_URL: address } })
	app.on("exit", (code) => process.exit(code ?? 0))
}

module.exports = { tunnelAddress }

if (require.main === module) {
	main().catch((error) => {
		console.error(error.message)
		process.exit(1)
	})
}
