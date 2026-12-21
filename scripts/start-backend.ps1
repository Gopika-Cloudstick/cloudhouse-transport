# Starts the Cloudhouse Transport backend (backend/ in this repo, port 8095) so a phone on the same Wi-Fi can reach it.
#
# Why not "go run .": it builds a new .exe in a new temp folder every time, Windows Firewall treats each one
# as a new program and saves a silent Block rule for it, and the phone then gets "Cannot reach the server".
# This builds to one fixed path instead, which needs one firewall Allow rule (see README, "Run it").
#
# Usage, from the cloudhouse-transport folder:  powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1

$ErrorActionPreference = "Stop"
$backend = Resolve-Path (Join-Path $PSScriptRoot "..\backend")
$exe = Join-Path $env:LOCALAPPDATA "cloudhouse-dev\cloudhouse-backend.exe"
$ruleName = "Cloudhouse Transport backend"

if (-not (Test-Path (Join-Path $backend ".env"))) {
	Write-Host "backend\.env is missing. Copy backend\.env.example to backend\.env and fill it in (see README, 'Run it')."
	exit 1
}

if (Get-NetTCPConnection -LocalPort 8095 -State Listen -ErrorAction SilentlyContinue) {
	Write-Host "Something is already listening on port 8095. Stop it first (close its window) and run this again."
	exit 1
}

if (-not (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue)) {
	Write-Host "Note: no firewall rule '$ruleName' yet, so a phone may not reach the backend. Run this once in an admin PowerShell:"
	Write-Host "  New-NetFirewallRule -DisplayName '$ruleName' -Direction Inbound -Action Allow -Profile Private -Program '$exe'"
	Write-Host ""
}

New-Item -ItemType Directory -Force (Split-Path $exe) | Out-Null
Push-Location $backend
try {
	Write-Host "Building the backend to $exe ..."
	go build -o $exe .
	if ($LASTEXITCODE -ne 0) { throw "go build failed" }
	Write-Host "Starting the backend on port 8095 (Ctrl+C stops it)"
	& $exe
} finally {
	Pop-Location
}
