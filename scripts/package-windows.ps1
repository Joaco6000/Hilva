#Requires -Version 7.2
[CmdletBinding()]
param(
    [string]$BuildDirectory = (Join-Path $PSScriptRoot '../src/desktop/bin/Release/net48'),
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '../dist'),
    [string]$ReportsDirectory = (Join-Path $PSScriptRoot '../build/windows-reports')
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Package validation requires Windows. Use the Windows workflow or a Windows development machine.' }
if ($env:HILVA_SUPABASE_URL -or $env:HILVA_SUPABASE_KEY) {
    throw 'Public packaging accepts offline builds only. Remove both HILVA_SUPABASE variables and rebuild.'
}
$root = Split-Path $PSScriptRoot -Parent
$buildPath = (Resolve-Path -LiteralPath $BuildDirectory).ProviderPath
$outputPath = [IO.Path]::GetFullPath($OutputDirectory)
$reportsPath = [IO.Path]::GetFullPath($ReportsDirectory)
foreach ($target in @($outputPath, $reportsPath)) {
    if ($target.TrimEnd('\', '/').Equals($buildPath.TrimEnd('\', '/'), [StringComparison]::OrdinalIgnoreCase) -or
        $target.StartsWith($buildPath.TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Output and report directories must be outside the build output.'
    }
}
$commit = & git -C $root rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $commit -notmatch '^[0-9a-f]{40}$') { throw 'Cannot resolve the source commit.' }
if ($env:GITHUB_SHA -and $env:GITHUB_SHA -ne $commit) { throw 'The checkout does not match the workflow commit.' }
# A local package also needs an exact committed source revision for SOURCE.txt.
$dirty = & git -C $root status --porcelain --untracked-files=normal
if ($LASTEXITCODE -ne 0 -or $dirty) { throw 'Commit the source changes locally before packaging, so SOURCE.txt identifies the exact revision.' }
$run = if ($env:GITHUB_RUN_ID) { "$($env:GITHUB_RUN_ID)-$($env:GITHUB_RUN_ATTEMPT)" } else { 'local' }
$name = "Hilva-windows-x64-$run-$($commit.Substring(0, 12))"
$zipPath = Join-Path $outputPath "$name.zip"
$checksumPath = "$zipPath.sha256"
if ((Test-Path -LiteralPath $zipPath) -or (Test-Path -LiteralPath $checksumPath)) {
    throw 'This package already exists. Choose a new OutputDirectory instead of overwriting a verified download.'
}
[void][IO.Directory]::CreateDirectory($outputPath)
[void][IO.Directory]::CreateDirectory($reportsPath)
$temporary = Join-Path ([IO.Path]::GetTempPath()) ('Hilva package checks ' + [Guid]::NewGuid().ToString('N'))
$stage = Join-Path $temporary 'staging/Hilva'
$candidate = Join-Path $temporary "$name.zip"
$extracted = Join-Path $temporary 'extracted package with spaces'
$package = Join-Path $extracted 'Hilva'
[void][IO.Directory]::CreateDirectory($temporary)
try {
    & node (Join-Path $PSScriptRoot 'package-windows.cjs') stage $buildPath $stage $commit
    if ($LASTEXITCODE -ne 0) { throw 'Package staging or offline safety checks failed.' }
    # ZipFile includes every staged file. Compress-Archive can omit hidden files.
    [IO.Compression.ZipFile]::CreateFromDirectory($stage, $candidate, [IO.Compression.CompressionLevel]::Optimal, $true)
    [IO.Compression.ZipFile]::ExtractToDirectory($candidate, $extracted)
    & node (Join-Path $PSScriptRoot 'package-windows.cjs') verify $package
    if ($LASTEXITCODE -ne 0) { throw 'The extracted ZIP failed integrity checks.' }

    # A separate PowerShell process releases the loaded WebView2 DLLs before cleanup.
    & (Get-Command pwsh).Source -NoProfile -NonInteractive -File (Join-Path $PSScriptRoot 'test-windows.ps1') `
        -PackageDirectory $package -ReportsDirectory $reportsPath
    if ($LASTEXITCODE -ne 0) { throw 'Native Windows checks failed; no distributable was produced.' }
    & node (Join-Path $PSScriptRoot 'package-windows.cjs') verify $package
    if ($LASTEXITCODE -ne 0) { throw 'Native checks changed the packaged files or left private data behind.' }

    # Only a successfully tested, immutable candidate reaches dist/.
    Move-Item -LiteralPath $candidate -Destination $zipPath
    $sha256 = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
    "$sha256  $name.zip" | Set-Content -LiteralPath $checksumPath -Encoding ascii
    Copy-Item -LiteralPath (Join-Path $stage 'package-manifest.json') -Destination $reportsPath
    if ($env:GITHUB_OUTPUT) {
        "zip_path=$zipPath" | Out-File -FilePath $env:GITHUB_OUTPUT -Append -Encoding utf8
        "checksum_path=$checksumPath" | Out-File -FilePath $env:GITHUB_OUTPUT -Append -Encoding utf8
        "sha256=$sha256" | Out-File -FilePath $env:GITHUB_OUTPUT -Append -Encoding utf8
    }
    if ($env:GITHUB_STEP_SUMMARY) {
        @"
## Verified Windows package

- File: $name.zip
- Source commit: $commit
- Platform: Windows x64 / .NET Framework 4.8
- Mode: offline, no backend credentials
- Checks: JavaScript, package integrity, DPAPI and WebView2 native smoke
- SHA-256: $sha256

Download the ZIP and checksum from Artifacts. Extract the full Hilva folder.
.NET Framework 4.8+ and WebView2 Evergreen Runtime must be installed on the user's PC.
This development preview still requires the manual staging checks in docs/setup.md.
"@ | Out-File -FilePath $env:GITHUB_STEP_SUMMARY -Append -Encoding utf8
    }
    Write-Host "Verified download: $zipPath"
}
finally {
    if (Test-Path -LiteralPath $temporary) {
        Remove-Item -LiteralPath $temporary -Recurse -Force
    }
}
