#Requires -Version 7.2
# These fixtures run on any PowerShell 7 host; they do not run Hilva or WebView2.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$scriptPath = Join-Path $PSScriptRoot '../scripts/test-windows.ps1'
$tokens = $null
$parseErrors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($scriptPath, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count -ne 0) {
    throw "test-windows.ps1 has syntax errors: $($parseErrors.Message -join '; ')"
}
# Load only the pure report parser, so no platform checks or application startup
# can be bypassed on the real test path just to support these fixtures.
$function = $ast.Find({
    param($node)
    $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -eq 'ConvertFrom-HilvaSmokeReport'
}, $true)
if ($null -eq $function) { throw 'The smoke-report parser was not found.' }
. ([scriptblock]::Create($function.Extent.Text))

$valid = @{ loaded = $true; title = 'Hilva'; bridge = 'object'; persisted = $true; cleared = $true }
$script:passed = 0

function Assert-Accepted {
    param([string]$Name, [string]$Json, [string]$ExpectedBridge = 'object')
    $actual = ConvertFrom-HilvaSmokeReport -Json $Json
    if ($actual.loaded -ne $true -or $actual.title -cne 'Hilva' -or
        $actual.bridge -cne $ExpectedBridge -or $actual.persisted -ne $true -or $actual.cleared -ne $true) {
        throw "FAIL: $Name returned an unexpected result."
    }
    $script:passed++
}

function Assert-Rejected {
    param([string]$Name, [AllowEmptyString()][string]$Json)
    $rejected = $false
    try { [void](ConvertFrom-HilvaSmokeReport -Json $Json) }
    catch { $rejected = $true }
    if (-not $rejected) { throw "FAIL: $Name incorrectly passed." }
    $script:passed++
}

$single = ConvertTo-Json -InputObject $valid -Compress
$double = ConvertTo-Json -InputObject $single -Compress
Assert-Accepted 'current double-encoded WebView2 success' $double
Assert-Accepted 'plain JSON object success' $single
Assert-Accepted 'success surrounded by whitespace' "`r`n$double`r`n"

# Actual smoke result from Windows run 46998192683: the native proxy is callable.
$observedCallable = '{"loaded":true,"title":"Hilva","bridge":"function","persisted":true,"cleared":true}'
Assert-Accepted 'observed callable proxy in plain JSON' $observedCallable 'function'
Assert-Accepted 'observed callable proxy in double JSON' (ConvertTo-Json -InputObject $observedCallable -Compress) 'function'
foreach ($field in @('loaded', 'persisted', 'cleared')) {
    $failed = $valid.Clone()
    $failed.bridge = 'function'
    $failed[$field] = $false
    $json = ConvertTo-Json -InputObject $failed -Compress
    Assert-Rejected "callable proxy with false $field in plain JSON" $json
    Assert-Rejected "callable proxy with false $field in double JSON" (ConvertTo-Json -InputObject $json -Compress)
}

foreach ($field in @('loaded', 'persisted', 'cleared')) {
    $failed = $valid.Clone()
    $failed[$field] = $false
    Assert-Rejected "$field is false" (ConvertTo-Json -InputObject (ConvertTo-Json -InputObject $failed -Compress) -Compress)
    $failed[$field] = 'true'
    Assert-Rejected "$field is a truthy string" (ConvertTo-Json -InputObject $failed -Compress)
    $failed[$field] = 1
    Assert-Rejected "$field is a truthy number" (ConvertTo-Json -InputObject $failed -Compress)
}
foreach ($field in @('loaded', 'title', 'bridge', 'persisted', 'cleared')) {
    $failed = $valid.Clone()
    $failed.Remove($field)
    Assert-Rejected "missing $field" (ConvertTo-Json -InputObject $failed -Compress)
}
$failed = $valid.Clone()
$failed.title = 'Different page'
Assert-Rejected 'wrong page title' (ConvertTo-Json -InputObject $failed -Compress)
$failed = $valid.Clone()
$failed.bridge = 'undefined'
Assert-Rejected 'missing native bridge' (ConvertTo-Json -InputObject $failed -Compress)
$failed.bridge = $true
Assert-Rejected 'bridge with wrong JSON type' (ConvertTo-Json -InputObject $failed -Compress)
foreach ($invalidBridge in @('Function', 'OBJECT')) {
    $failed.bridge = $invalidBridge
    Assert-Rejected "bridge type has incorrect casing: $invalidBridge" (ConvertTo-Json -InputObject $failed -Compress)
}

Assert-Rejected 'native exception text' 'FAIL: WebView2 startup failed'
Assert-Rejected 'malformed JSON' '{"loaded":'
Assert-Rejected 'JSON null' 'null'
Assert-Rejected 'JSON boolean' 'true'
Assert-Rejected 'JSON array' '[]'
Assert-Rejected 'single-object JSON array' "[$single]"
Assert-Rejected 'double-encoded single-object array' (ConvertTo-Json -InputObject "[$single]" -Compress)
Assert-Rejected 'array of an encoded object' "[$double]"
Assert-Rejected 'empty report' ''
Assert-Rejected 'extra JSON encoding' (ConvertTo-Json -InputObject $double -Compress)
Write-Output "Smoke-report parser: $script:passed fixtures passed."
