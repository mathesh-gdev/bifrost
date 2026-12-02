param(
    [switch]$SkipBuild,
    [string]$OutputDir = ""
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$DesktopDir = Join-Path $RepoRoot "desktop"
$MsixDir = $PSScriptRoot

# Read version from root Cargo.toml (e.g. 1.0.0 -> 1.0.0.0)
$cargoToml = Get-Content -Raw -Path (Join-Path $RepoRoot "Cargo.toml")
if ($cargoToml -match '(?m)^version\s*=\s*"(\d+\.\d+\.\d+)"') {
    $AppVersion = $Matches[1]
} else {
    throw "Could not parse workspace version from Cargo.toml"
}
$MsixVersion = "$AppVersion.0"

if ([string]::IsNullOrWhiteSpace($OutputDir)) {
    $OutputDir = Join-Path $RepoRoot "target\msix"
}
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null

if (-not $SkipBuild) {
    Write-Host "[MSIX] Building production Tauri desktop binary (bifrost-desktop.exe)..."
    Push-Location $DesktopDir
    try {
        $noUpdaterConfig = Join-Path $env:TEMP "tauri-no-updater.json"
        '{"bundle":{"createUpdaterArtifacts":false}}' | Set-Content -Path $noUpdaterConfig -Encoding utf8
        npm run tauri -- build --no-bundle --ci --config $noUpdaterConfig
        if ($LASTEXITCODE -ne 0) { throw "Tauri production build failed" }
    } finally {
        Pop-Location
    }
}

$ExePath = Join-Path $RepoRoot "target\release\bifrost-desktop.exe"
if (-not (Test-Path $ExePath)) {
    $AltExePath = Join-Path $DesktopDir "src-tauri\target\release\bifrost-desktop.exe"
    if (Test-Path $AltExePath) {
        $ExePath = $AltExePath
    } else {
        throw "Could not find bifrost-desktop.exe at $ExePath or $AltExePath"
    }
}

$MakeAppx = Get-ChildItem "C:\Program Files (x86)\Windows Kits\10\bin\*\x64\makeappx.exe" -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending |
    Select-Object -First 1 -ExpandProperty FullName
if (-not $MakeAppx) {
    throw "MakeAppx.exe not found in Windows 10/11 SDK."
}

$StagingDir = Join-Path $RepoRoot "target\msix-staging"
if (Test-Path $StagingDir) {
    Remove-Item -Recurse -Force $StagingDir
}
New-Item -ItemType Directory -Force -Path $StagingDir | Out-Null

# Stage binary, manifest (synced to MsixVersion), tile assets, and licenses
Copy-Item $ExePath (Join-Path $StagingDir "bifrost-desktop.exe")
$manifestXml = Get-Content -Raw -Path (Join-Path $MsixDir "AppxManifest.xml")
$manifestXml = $manifestXml -creplace '(?<=\s)Version="[^"]+"', "Version=`"$MsixVersion`""
[System.IO.File]::WriteAllText((Join-Path $StagingDir "AppxManifest.xml"), $manifestXml, [System.Text.UTF8Encoding]::new($false))

Copy-Item -Recurse -Force (Join-Path $MsixDir "Assets") (Join-Path $StagingDir "Assets")

foreach ($doc in @("LICENSE", "THIRD_PARTY_LICENSES.md", "APP-STORE-EXCEPTION.md")) {
    $srcDoc = Join-Path $RepoRoot $doc
    if (Test-Path $srcDoc) {
        Copy-Item $srcDoc (Join-Path $StagingDir $doc)
    }
}
$LicensesDir = Join-Path $RepoRoot "LICENSES"
if (Test-Path $LicensesDir) {
    Copy-Item -Recurse -Force $LicensesDir (Join-Path $StagingDir "LICENSES")
}

$OutMsix = Join-Path $OutputDir "BifrostIsland-$MsixVersion-x64.msix"
if (Test-Path $OutMsix) {
    Remove-Item -Force $OutMsix
}

Write-Host "[MSIX] Packing $OutMsix with $MakeAppx..."
& $MakeAppx pack /o /d $StagingDir /p $OutMsix
if ($LASTEXITCODE -ne 0) {
    throw "MakeAppx.exe failed with exit code $LASTEXITCODE"
}

Write-Host "[MSIX] Created: $OutMsix"
