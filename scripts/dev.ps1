# Starts the app in development mode, with an up-to-date PATH (cargo included).
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
Set-Location (Join-Path $PSScriptRoot '..')
npm run tauri dev
