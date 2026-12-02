#Requires -Version 7.2
# Intended for a disposable Windows CI runner. End users install prerequisites
# from the Microsoft links in README-WINDOWS.md; the ZIP never runs an installer.
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or -not [Environment]::Is64BitProcess) {
    throw 'Use 64-bit PowerShell on Windows.'
}

function Get-EvergreenVersion {
    # Microsoft-documented 64-bit Windows machine/user registrations.
    $keys = @(
        'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
        'HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
    )
    foreach ($key in $keys) {
        $value = Get-ItemPropertyValue -LiteralPath $key -Name pv -ErrorAction SilentlyContinue
        $version = $null
        if ([Version]::TryParse([string]$value, [ref]$version) -and $version -gt [Version]'0.0.0.0') {
            return $version.ToString()
        }
    }
    return $null
}

$installed = Get-EvergreenVersion
if ($installed) {
    Write-Host "WebView2 Evergreen Runtime is installed: $installed"
    return
}
$temporary = Join-Path ([IO.Path]::GetTempPath()) ('Hilva-WebView2-' + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($temporary)
$installer = Join-Path $temporary 'MicrosoftEdgeWebview2Setup.exe'
try {
    Invoke-WebRequest -Uri 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $installer -TimeoutSec 120
    $signature = Get-AuthenticodeSignature -LiteralPath $installer
    if ($signature.Status -ne 'Valid' -or $null -eq $signature.SignerCertificate -or
        $signature.SignerCertificate.Subject -notmatch '(?:^|,\s*)O=Microsoft Corporation(?:,|$)') {
        throw 'The WebView2 installer does not have a valid Microsoft signature.'
    }
    $process = Start-Process -FilePath $installer -ArgumentList '/silent', '/install' -PassThru
    try {
        if (-not $process.WaitForExit(300000)) {
            $process.Kill($true)
            [void]$process.WaitForExit(10000)
            throw 'WebView2 Runtime installation timed out.'
        }
        if ($process.ExitCode -ne 0) {
            throw "WebView2 Runtime installation failed with exit code $($process.ExitCode)."
        }
    }
    finally { $process.Dispose() }
    $installed = Get-EvergreenVersion
    if (-not $installed) { throw 'WebView2 Runtime was not registered after installation.' }
    Write-Host "WebView2 Evergreen Runtime installed: $installed"
}
finally {
    Remove-Item -LiteralPath $temporary -Recurse -Force
}
