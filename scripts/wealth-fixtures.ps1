# Download public reference DATA only. No upstream program is executed.
# Run from the repository root, then: $env:WEALTH_FIXTURES="$PWD/private"; npx vitest run src/wealth --silent=false
$ErrorActionPreference = 'Stop'
$base = 'https://raw.githubusercontent.com/greesyB/Exiled-Exchange-2-stashvalue/6c88b48e6702f85fee52ff73da7b3e070540cd45/main/test/stash'
$cases = @(
    @('1920x1080', 'runes', 'non-currency'),
    @('1920x1080', 'currency', 'currency'),
    @('2560x1440', 'currency_art_near_count', 'currency_art_near_count'),
    @('2560x1440', 'currency_art_under_count', 'currency_art_under_count'),
    @('1920x1080', 'currency_text_large', '1080_currency_text_large'),
    @('1920x1080', 'currency_text_verylarge', '1080_currency_text_verylarge'),
    @('2560x1440', 'currency_text_large', '1440_currency_text_large'),
    @('2560x1440', 'currency_text_verylarge', '1440_currency_text_verylarge')
)
Add-Type -AssemblyName System.Drawing
$directory = Join-Path $PSScriptRoot '../private'
New-Item -ItemType Directory -Force $directory | Out-Null
foreach ($case in $cases) {
    $resolution, $name, $stem = $case
    $prefix = Join-Path $directory "wealth-$stem"
    Invoke-WebRequest "$base/samples/$resolution/$name.jpg" -OutFile "$prefix.jpg"
    Invoke-WebRequest "$base/expected/$resolution/$name.json" -OutFile "$prefix-expected.json"
    $bitmap = [Drawing.Bitmap]::new("$prefix.jpg")
    try {
        $rect = [Drawing.Rectangle]::new(0, 0, $bitmap.Width, $bitmap.Height)
        $bits = $bitmap.LockBits($rect, [Drawing.Imaging.ImageLockMode]::ReadOnly, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
        try {
            $bytes = [byte[]]::new($bitmap.Width * $bitmap.Height * 4)
            [Runtime.InteropServices.Marshal]::Copy($bits.Scan0, $bytes, 0, $bytes.Length)
            [IO.File]::WriteAllBytes("$prefix.bgra", $bytes)
        } finally { $bitmap.UnlockBits($bits) }
    } finally { $bitmap.Dispose() }
}
