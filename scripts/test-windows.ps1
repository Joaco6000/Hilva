#Requires -Version 7.2
<#
Runs the native checks from an extracted Windows package. Only the generated
test reports are copied out; WebView2 profiles and session files are never
included in the reports. Use a package path containing spaces in CI.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PackageDirectory,
    [Parameter(Mandatory)][string]$ReportsDirectory,
    [ValidateRange(10, 600)][int]$TimeoutSeconds = 120
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function ConvertFrom-HilvaSmokeReport {
    param([Parameter(Mandatory)][string]$Json)

    # ExecuteScriptAsync encodes the string returned by JSON.stringify again.
    $result = ConvertFrom-Json -InputObject $Json -NoEnumerate -ErrorAction Stop
    if ($result -is [string]) {
        $result = ConvertFrom-Json -InputObject $result -NoEnumerate -ErrorAction Stop
    }
    if ($null -eq $result -or $result -isnot [pscustomobject]) {
        throw 'The WebView2 smoke report is not a JSON object.'
    }
    foreach ($field in @('loaded', 'persisted', 'cleared')) {
        $property = $result.PSObject.Properties[$field]
        if ($null -eq $property -or $property.Value -isnot [bool] -or -not $property.Value) {
            throw "The WebView2 smoke check '$field' did not pass."
        }
    }
    $title = $result.PSObject.Properties['title']
    if ($null -eq $title -or $title.Value -isnot [string] -or $title.Value -cne 'Hilva') {
        throw "The WebView2 smoke check 'title' did not match its expected value."
    }
    # Microsoft documents Function/Object prototype handling for host-object proxies:
    # https://learn.microsoft.com/en-us/dotnet/api/microsoft.web.webview2.core.corewebview2.addhostobjecttoscript
    # The Windows runner returned 'function' for a working synchronous proxy.
    # Successful native save/read/clear operations are still required above.
    $bridge = $result.PSObject.Properties['bridge']
    if ($null -eq $bridge -or $bridge.Value -isnot [string] -or $bridge.Value -cnotin @('object', 'function')) {
        throw "The WebView2 smoke check 'bridge' must identify an object or function proxy."
    }
    return $result
}

function Invoke-HilvaNativeTest {
    param(
        [Parameter(Mandatory)][string]$Executable,
        [Parameter(Mandatory)][string]$WorkingDirectory,
        [Parameter(Mandatory)][string]$TemporaryDirectory,
        [Parameter(Mandatory)][string]$Argument,
        [Parameter(Mandatory)][string]$ReportPath,
        [Parameter(Mandatory)][int]$Timeout
    )

    if (Test-Path -LiteralPath $ReportPath) {
        throw "A stale native-test report is present: $ReportPath. Use a fresh extraction."
    }
    $started = [DateTime]::UtcNow
    $process = [System.Diagnostics.Process]::new()
    $process.StartInfo.FileName = $Executable
    $process.StartInfo.UseShellExecute = $false
    # Start outside the package to exercise executable-relative asset loading.
    $process.StartInfo.WorkingDirectory = $WorkingDirectory
    $process.StartInfo.ArgumentList.Add($Argument)
    $process.StartInfo.Environment['TEMP'] = $TemporaryDirectory
    $process.StartInfo.Environment['TMP'] = $TemporaryDirectory
    $wasStarted = $false
    try {
        $wasStarted = $process.Start()
        if (-not $wasStarted) { throw "Could not start Hilva $Argument." }
        if (-not $process.WaitForExit($Timeout * 1000)) {
            $process.Kill($true)
            [void]$process.WaitForExit(10000)
            throw "Hilva $Argument exceeded the ${Timeout}-second timeout."
        }
        if ($process.ExitCode -ne 0) {
            throw "Hilva $Argument failed with exit code $($process.ExitCode)."
        }
        if (-not (Test-Path -LiteralPath $ReportPath -PathType Leaf)) {
            throw "Hilva $Argument exited without its expected report."
        }
        # The file did not exist before this process. Also reject an old mtime.
        if ((Get-Item -LiteralPath $ReportPath).LastWriteTimeUtc -lt $started.AddSeconds(-2)) {
            throw "Hilva $Argument produced a stale report."
        }
        return Get-Content -LiteralPath $ReportPath -Raw
    }
    finally {
        try {
            if ($wasStarted -and -not $process.HasExited) {
                $process.Kill($true)
                [void]$process.WaitForExit(10000)
            }
        }
        finally { $process.Dispose() }
    }
}

if (-not $IsWindows -or
    [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64' -or
    [System.Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -ne 'X64') {
    throw 'Run these checks in 64-bit PowerShell 7 on Windows x64.'
}

$packagePath = (Resolve-Path -LiteralPath $PackageDirectory).ProviderPath.TrimEnd('\', '/')
$reportsPath = [IO.Path]::GetFullPath($ReportsDirectory).TrimEnd('\', '/')
if ($reportsPath.Equals($packagePath, [StringComparison]::OrdinalIgnoreCase) -or
    $reportsPath.StartsWith($packagePath + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'ReportsDirectory must be outside the extracted package.'
}
[void][IO.Directory]::CreateDirectory($reportsPath)
$exePath = Join-Path $packagePath 'Hilva.exe'
$corePath = Join-Path $packagePath 'Microsoft.Web.WebView2.Core.dll'
foreach ($required in @($exePath, $corePath)) {
    if (-not (Test-Path -LiteralPath $required -PathType Leaf)) {
        throw "Required packaged dependency is missing: $required"
    }
}

$testNames = @('self-test.txt', 'smoke-test.txt')
# Check both before starting so an old smoke report cannot masquerade as new.
foreach ($name in $testNames) {
    if (Test-Path -LiteralPath (Join-Path $packagePath $name)) {
        throw "A stale native-test report is present: $name. Use a fresh extraction."
    }
}
$testTemporaryDirectory = Join-Path ([IO.Path]::GetTempPath()) ('Hilva Windows checks ' + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($testTemporaryDirectory)
$summary = [ordered]@{
    status = 'failed'
    checkedAtUtc = [DateTime]::UtcNow.ToString('o')
    dotNetFrameworkRelease = $null
    webView2Version = $null
    selfTest = 'not run'
    smokeTest = 'not run'
    error = $null
}
try {
    $framework = Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full' -Name Release
    $summary.dotNetFrameworkRelease = [int]$framework.Release
    if ($summary.dotNetFrameworkRelease -lt 528040) {
        throw '.NET Framework 4.8 or newer is required; the .NET SDK alone does not satisfy this prerequisite.'
    }

    $loaderDirectory = @($packagePath, (Join-Path $packagePath 'runtimes/win-x64/native')) |
        Where-Object { Test-Path -LiteralPath (Join-Path $_ 'WebView2Loader.dll') -PathType Leaf } |
        Select-Object -First 1
    if (-not $loaderDirectory) { throw 'The packaged x64 WebView2Loader.dll is missing.' }
    try {
        [void][Reflection.Assembly]::LoadFrom($corePath)
        [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::SetLoaderDllFolderPath($loaderDirectory)
        $summary.webView2Version = [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::GetAvailableBrowserVersionString($null)
        if ($summary.webView2Version -notmatch '^\d+\.\d+\.\d+\.\d+$') {
            throw 'The available browser is not the stable WebView2 Runtime.'
        }
    }
    catch {
        throw "WebView2 runtime probe failed. Install the Microsoft Edge WebView2 Evergreen Runtime and retain the packaged loader and Core DLL. $($_.Exception.Message)"
    }

    $common = @{
        Executable = $exePath
        WorkingDirectory = $reportsPath
        TemporaryDirectory = $testTemporaryDirectory
        Timeout = $TimeoutSeconds
    }
    $summary.selfTest = 'failed'
    $selfReport = Invoke-HilvaNativeTest @common -Argument '--self-test' -ReportPath (Join-Path $packagePath 'self-test.txt')
    if ($selfReport.Trim() -cne 'PASS: DPAPI CurrentUser save/read/clear; no plaintext tokens.') {
        throw 'The native DPAPI report did not confirm save/read/clear and encrypted storage.'
    }
    $summary.selfTest = 'passed'

    $summary.smokeTest = 'failed'
    $smokeReport = Invoke-HilvaNativeTest @common -Argument '--smoke-test' -ReportPath (Join-Path $packagePath 'smoke-test.txt')
    [void](ConvertFrom-HilvaSmokeReport -Json $smokeReport)
    $summary.smokeTest = 'passed'
    $summary.status = 'passed'
    Write-Host "Windows checks passed (.NET Framework release $($summary.dotNetFrameworkRelease); WebView2 $($summary.webView2Version))."
}
catch {
    $summary.error = $_.Exception.Message
    throw
}
finally {
    foreach ($name in $testNames) {
        $testReport = Join-Path $packagePath $name
        if (Test-Path -LiteralPath $testReport -PathType Leaf) {
            Copy-Item -LiteralPath $testReport -Destination (Join-Path $reportsPath $name) -Force
            Remove-Item -LiteralPath $testReport -Force
        }
    }
    # Only startup exceptions from this invocation are exported, never profiles.
    $startupErrors = @(Get-ChildItem -LiteralPath $testTemporaryDirectory -Filter startup-error.txt -Recurse -File -ErrorAction SilentlyContinue)
    for ($i = 0; $i -lt $startupErrors.Count; $i++) {
        Copy-Item -LiteralPath $startupErrors[$i].FullName -Destination (Join-Path $reportsPath "startup-error-$i.txt") -Force
    }
    $summary | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $reportsPath 'windows-checks.json') -Encoding utf8
    # WebView2 can release its temporary profile slightly after the host exits.
    for ($attempt = 0; $attempt -lt 5; $attempt++) {
        try {
            Remove-Item -LiteralPath $testTemporaryDirectory -Recurse -Force
            break
        }
        catch {
            if ($attempt -eq 4) { Write-Warning 'A temporary test profile is still in use. It is outside the package and reports.' }
            else { Start-Sleep -Milliseconds 300 }
        }
    }
}
