# Hilva Desktop

Open-source inventory, sales and business management for Windows. Manage product variants, stock, retail and wholesale sales, cash reconciliation, reports, backups and optional shared business accounts.

[Español](README.es.md) · [Setup](docs/setup.md) · [Architecture](docs/architecture.md) · [Database](supabase/README.md) · [Security](SECURITY.md)

## Status

Development preview based on 0.2.1 (build 3). The original C# host was adapted to portable backend configuration. The project includes the HTML/CSS/JavaScript frontend and the SQL installation chain.

- A previous build compiled on Windows, passed the DPAPI and WebView2 smoke tests, and was manually exercised against a separate Supabase staging project, including email login and the repaired HUD.
- The 15 SQL installation scripts were applied successfully in staging; simulated SQL identities tested isolation, roles, sales, idempotency and cancellation.
- The current source adds scoped, durable pending-sale requests, a backend-bound session envelope and automated tests. Its Windows integration and real network fault handling must be retested before distribution. This is not a certified production release.

## Build

Windows 10/11 x64, Node.js 22, .NET SDK 8, .NET Framework 4.8 and WebView2 Runtime. Run in PowerShell from the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build.ps1
Start-Process '.\src\desktop\bin\Release\net48\Hilva.exe'
```

Offline mode is the default. For cloud mode, provision your own Supabase project and configure the OTP email templates as described in the [database setup](supabase/README.md). Use only a publishable key; never commit generated assets. The development profile is separate from the original Hilva installation. Read the [upgrade and recovery notes](docs/setup.md) before updating an existing development installation.

## Contributing and license

See [CONTRIBUTING](CONTRIBUTING.md). Hilva's original code is offered under the [GNU Affero General Public License, version 3 only (AGPL-3.0-only)](LICENSE). Third-party components remain subject to their own licenses and notices in `third_party/`. System fonts are used by default in the source package.
