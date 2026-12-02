# Hilva for Windows

This ZIP contains the Hilva desktop development preview for Windows x64. It starts in offline mode: cloud accounts are not configured, and no backend credentials are included.

## Requirements

- Windows 10 or Windows 11, x64.
- [.NET Framework 4.8 Runtime](https://dotnet.microsoft.com/en-us/download/dotnet-framework/net48), or a compatible newer .NET Framework runtime. The .NET SDK is not required to run Hilva.
- [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download). Use the Evergreen Bootstrapper for an online installation, or the Evergreen Standalone Installer for x64 when installing without an internet connection.

The ZIP includes Hilva's WebView2 assemblies and native loader. The .NET Framework and WebView2 Runtime installers are not bundled. Install the runtimes if they are missing; the Microsoft Edge browser alone does not replace WebView2 Runtime. Node.js and build tools are not needed to run this package.

## Download and open

1. Open the [Hilva repository](https://github.com/Joaco6000/Hilva), then **Actions → Source checks and Windows ZIP**.
2. Select a successful run for the intended revision and download the Windows ZIP and SHA-256 checksum from **Artifacts**. Package downloads expire after 14 days, subject to repository settings.
3. If desired, calculate the archive's hash with PowerShell and compare it with the downloaded checksum:

   ```powershell
   Get-FileHash -Algorithm SHA256 -LiteralPath '.\your-downloaded-Hilva.zip'
   ```

4. Use **Extract All** to unpack the entire ZIP into a folder you can write to. Keep every file and subfolder together.
5. Open `Hilva.exe` from the extracted folder. Choose **Usar modo sin conexión** to use local inventory and sales.

Do not open the executable from inside the ZIP, copy it out on its own, or flatten the `runtimes/` and `appcontent/` directories. If Hilva cannot start, confirm that both required runtimes are installed and extract the full ZIP again into a fresh folder.

## What the package contains

The package preserves the complete Release build, including the executable, managed dependencies, native WebView2 loader and frontend assets. It also includes:

- `LICENSE` and `third_party/`: Hilva's license and dependency notices.
- `SOURCE.txt`: the source revision associated with the package.
- `package-manifest.json`: file hashes for the packaged files.
- `README-WINDOWS.md`: this guide.

Credentials, configured cloud endpoints, sessions, browser profiles, business records and test reports are not part of this public offline package. To configure your own cloud backend, use the source repository and its build/setup and database guides.

## Verification and limitations

Before GitHub Actions uploads the ZIP, the packaging script extracts it to a fresh temporary folder with spaces in its path. It runs `Hilva.exe --self-test` for DPAPI encryption and save/read/clear, then `Hilva.exe --smoke-test` for page loading, the native bridge and session persistence. Both reports must pass validation; process exit alone is insufficient. Separate verification reports are retained for 7 days.

These checks do not exercise real OTP emails, backend roles, sales and cancellation against a server, native export dialogs, network outages or existing-profile upgrades. The package remains a development preview.

## Existing data and upgrades

Before updating, close Hilva after synchronizing any pending cloud sales and checking their server history. Back up local inventory through the application. Extract a new version into a fresh application folder; do not merge it with old generated files.

The development profile is `%LOCALAPPDATA%\Hilva-Development`. Do not delete it to resolve a queue issue or upload it to GitHub. Pending sales and inventory are not encrypted at rest. Keep regular backups and use separate Windows accounts on shared computers.

If Hilva warns about a legacy queue, preserve the profile and follow the repository's upgrade and recovery guidance before continuing. A pending ticket is not confirmation that the server accepted a sale.
