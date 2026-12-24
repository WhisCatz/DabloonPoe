# Takes the README screenshots (docs/*.png) with headless Edge, from scripts/screenshots/index.html:
# the app's real views with a mocked backend. Needs the dev server (npm run dev) on port 1420.
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
if (-not (Test-Path $edge)) { throw "Microsoft Edge not found: $edge" }
New-Item -ItemType Directory -Force docs | Out-Null
$profile = Join-Path $env:TEMP 'lazypoe2-screenshots'

$shots = @(
    @{ name = 'overlay-exalted'; query = 'view=overlay&item=rare-crossbow&pick=exalted'; size = '650,910' },
    @{ name = 'overlay-chaos';   query = 'view=overlay&item=rare-gloves&pick=chaos';     size = '650,990' },
    @{ name = 'overlay-regal';   query = 'view=overlay&item=magic-sword&pick=regal';     size = '650,860' },
    @{ name = 'main-window';     query = 'view=main&item=rare-crossbow';                 size = '900,900' },
    @{ name = 'options';         query = 'view=main&options=1';                          size = '900,1115' }
)
# Edge writes harmless messages on stderr: don't stop on them.
$ErrorActionPreference = 'Continue'
foreach ($shot in $shots) {
    $file = Join-Path (Resolve-Path docs) "$($shot.name).png"
    $url = "http://localhost:1420/scripts/screenshots/index.html?$($shot.query)"
    & $edge --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=2 `
        --user-data-dir="$profile" --virtual-time-budget=6000 --window-size="$($shot.size)" `
        --screenshot="$file" $url 2>&1 | Out-Null
    Write-Host "$($shot.name).png"
}
