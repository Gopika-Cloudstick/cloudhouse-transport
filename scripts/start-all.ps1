# Starts everything "Login as" needs on this machine, each in its own window. What is already running is left alone.
#   8095 backend, 5173 super admin console, 8081 app in a browser (mobile businesses), 5174 website (website businesses)
#
# Usage, from the cloudhouse-transport folder:  powershell -ExecutionPolicy Bypass -File scripts\start-all.ps1
# The website is a separate project; -Website says where it is if it is not the "Seamens Transport" folder next to this one.

param([string]$Website = (Join-Path $PSScriptRoot "..\..\Seamens Transport\frontend"))

$root = Split-Path $PSScriptRoot -Parent

function Start-Part($name, $port, $folder, $command) {
	if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
		Write-Host "$name is already running on port $port"
		return
	}
	if (-not (Test-Path $folder)) {
		Write-Host "$name not started: there is no folder $folder"
		return
	}
	Start-Process powershell -WorkingDirectory $folder -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-Command", $command
	Write-Host "$name starting on port $port"
}

Start-Part "Backend" 8095 $root "& '.\scripts\start-backend.ps1'"
Start-Part "Super admin console" 5173 (Join-Path $root "superadmin-web") "npm run dev"
Start-Part "App (browser)" 8081 $root "npm run web"
Start-Part "Website" 5174 $Website "npm run dev"
