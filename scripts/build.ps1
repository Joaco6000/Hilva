$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
node scripts/prepare-assets.cjs
if ($LASTEXITCODE -ne 0) { throw 'Asset preparation failed' }
node --test tests/*.test.cjs
if ($LASTEXITCODE -ne 0) { throw 'Tests failed' }
dotnet build src/desktop/Hilva.csproj -c Release
if ($LASTEXITCODE -ne 0) { throw 'Windows build failed' }
Write-Output 'Build output: src/desktop/bin/Release/net48/'
