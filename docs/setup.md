# Build and configuration

Windows 10/11 x64, Node.js 22, .NET SDK 8, .NET Framework 4.8 and Microsoft Edge WebView2 Runtime. Run from the repository root:

```powershell
node scripts/prepare-assets.cjs
node --test tests/*.test.cjs
dotnet build src/desktop/Hilva.csproj -c Release
```

Output: `src/desktop/bin/Release/net48/`. Keep the complete output together. For an authorized cloud backend, set these variables before preparing assets:

```powershell
$env:HILVA_SUPABASE_URL = 'https://yourproject.supabase.co'
$env:HILVA_SUPABASE_KEY = 'sb_publishable_REPLACE_ME'
node scripts/prepare-assets.cjs
dotnet build src/desktop/Hilva.csproj -c Release
```

Only use a publishable key. Generated assets and backend origin are excluded from Git. See [database setup](../supabase/README.md). The native host permits the configured HTTPS Supabase host and packaged assets only. Development uses the separate `Hilva-Development` local profile, preserving the original installation. Back up data before migration.

On Windows run the built `Hilva.exe --self-test` and `Hilva.exe --smoke-test`; inspect the generated `self-test.txt` and `smoke-test.txt` beside the executable. Confirm DPAPI, loaded page, bridge, save/read and clear. Test sales, exports and OTP manually against a staging database. A previous build passed these checks on Windows; rerun them for the current revision. The current source was tested with Node.js, not compiled or exercised in WebView2 in the preparation environment.

## Upgrading and recovering pending sales

Before updating, close the previous application after synchronizing all pending sales and checking its history. Back up local inventory using the application. Never delete the `Hilva-Development` Windows profile to resolve a queue issue. The first launch of this revision requires a fresh sign-in if the old session did not record its backend.

The new queue is scoped to the backend URL, authenticated user ID and business ID. It allows up to 50 pending sales per scope and rejects additional sales before recording them. An online sale is also persisted before the request is sent. Pending entries retain their original request IDs when retried; rejected entries require explicit review. Check the server history before discarding an entry, because a lost response may conceal a successful server commit. A pending ticket is not confirmation of server acceptance.

Old `tiendastock-queue-v1` data has no verifiable account ownership. It is left untouched and is not automatically displayed or submitted in the new version. If the application warns about a legacy queue, stop using that queue, preserve the Windows profile and reconcile its contents against the original account and server history using the previous build or a qualified administrator. Do not upload a local profile or session to GitHub. This revision cannot infer the correct owner or recover entries already lost in earlier versions. Pending sales and local inventory are not encrypted at rest; separate Windows profiles are recommended for shared devices.

Use a fresh source directory for this revision rather than mixing old generated files with the public package. The optional bundled font is not needed: the CSS uses a system fallback. No change to the SQL schema is required for these frontend corrections.
