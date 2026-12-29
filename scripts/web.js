// Runs the app's web build for the console's "Login as" window (mobile businesses). It talks to the local API unless
// EXPO_PUBLIC_API_URL is already set; .env.local may point at a phone tunnel that a browser on this machine does not need.
const { spawn } = require("node:child_process")
process.env.EXPO_PUBLIC_API_URL ??= `http://localhost:${process.env.PORT || 8095}/api/v1`
const child = spawn("npx", ["expo", "start", "--web", "--port", "8081"], { stdio: "inherit", shell: true, env: process.env })
child.on("exit", (code) => process.exit(code ?? 0))
