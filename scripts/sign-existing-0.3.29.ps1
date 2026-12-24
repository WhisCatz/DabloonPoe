# Compatibility entry point: no password prompt, rebuild, key change or publication.
# The historically configured empty value is preserved by the JS argument array.
$ErrorActionPreference = 'Stop'
& node (Join-Path $PSScriptRoot 'sign-existing-0.3.29.cjs')
if ($LASTEXITCODE -ne 0) { throw 'Signing failed; no retry performed.' }
