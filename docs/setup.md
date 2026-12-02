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

On Windows run the built `Hilva.exe --self-test` and `Hilva.exe --smoke-test`; inspect the generated `self-test.txt` and `smoke-test.txt` beside the executable. Confirm DPAPI, loaded page, bridge, save/read and clear. A smoke-test process can exit successfully even when its checks fail, so its exit code alone is insufficient. The packaging script below invokes `scripts/test-windows.ps1`, which rejects stale reports, applies a timeout and validates fresh reports, including the smoke test's double-encoded JSON. A previous build passed these checks on Windows; rerun them for the revision being distributed.

## Build a downloadable Windows ZIP

Use a fresh checkout on Windows with the build requirements above and **PowerShell 7.2 or newer** (`pwsh`). Commit any source changes locally before packaging: the packager requires a clean checkout so `SOURCE.txt` identifies the exact source revision. This does not push changes to GitHub. The public package is offline-only. It does not accept backend credentials; a configured cloud build must not be distributed through this packaging path. Run from the repository root:

```powershell
$env:HILVA_SUPABASE_URL = ''
$env:HILVA_SUPABASE_KEY = ''
node scripts/prepare-assets.cjs
if ($LASTEXITCODE -ne 0) { throw 'Asset preparation failed' }
node --test tests/*.test.cjs
if ($LASTEXITCODE -ne 0) { throw 'Tests failed' }
dotnet build src/desktop/Hilva.csproj -c Release
if ($LASTEXITCODE -ne 0) { throw 'Windows build failed' }
pwsh -NoProfile -File ./scripts/package-windows.ps1
if ($LASTEXITCODE -ne 0) { throw 'Windows packaging or verification failed' }
```

The packager stages the complete `src/desktop/bin/Release/net48/` output, preserving managed assemblies, the native `runtimes/win-x64/native/WebView2Loader.dll` and all `appcontent/` files. It verifies offline configuration and excludes credentials, sessions, browser profiles, business data and test reports. It also includes `LICENSE`, `third_party/`, `README-WINDOWS.md` (from `docs/windows-package.md`), source identification in `SOURCE.txt`, and file hashes in `package-manifest.json`.

The ZIP and its SHA-256 checksum are written to `dist/`. Before success, the script extracts the ZIP to a fresh temporary path containing spaces and runs the DPAPI and WebView2 checks against that extracted copy. This tests the files users actually download. Do not substitute a ZIP containing only `Hilva.exe`, flatten dependency folders, or add local profiles to the archive. See the [Windows package guide](windows-package.md) for end-user prerequisites and launch instructions.

## GitHub Actions and artifact download

`.github/workflows/check.yml`, named **Source checks and Windows ZIP**, runs on pushes, pull requests and manual `workflow_dispatch`. The Windows Server 2022 job waits for the source checks, builds offline, verifies the extracted ZIP and uploads it only after successful verification. The workflow uses read-only repository contents permission and does not create a GitHub Release.

Once this workflow has been published to the repository:

1. Open **Actions → Source checks and Windows ZIP** in GitHub.
2. Choose **Run workflow**, select the branch and start the run. GitHub exposes this button after the workflow with `workflow_dispatch` exists on the default branch.
3. Open the successful run and download the Windows ZIP and SHA-256 checksum from **Artifacts**. The ZIP is uploaded directly using `actions/upload-artifact@v7` with `archive: false`, so there is no second ZIP wrapper.
4. Review the separate Windows verification reports if diagnosing a failure. Package artifacts are retained for 14 days; reports are retained for 7 days, subject to repository retention limits.

Re-running an old commit that lacks the upload steps will not add artifacts to that old workflow. Run the revision containing these changes. A local review or prepared workflow is not evidence that its Windows job has passed; check that specific run's conclusion and reports.

## Checks still requiring staging

The automated Windows checks cover DPAPI, loading the packaged page, the native bridge and session save/read/clear. Test sales, cancellation, roles, backups, Excel export and OTP manually against an independent staging database. Real network interruptions, pending-sale recovery and upgrades from existing profiles also need testing. An offline artifact with passing checks does not establish production readiness.

## Upgrading and recovering pending sales

Before updating, close the previous application after synchronizing all pending sales and checking its history. Back up local inventory using the application. Never delete the `Hilva-Development` Windows profile to resolve a queue issue. The first launch of this revision requires a fresh sign-in if the old session did not record its backend.

The new queue is scoped to the backend URL, authenticated user ID and business ID. It allows up to 50 pending sales per scope and rejects additional sales before recording them. An online sale is also persisted before the request is sent. Pending entries retain their original request IDs when retried; rejected entries require explicit review. Check the server history before discarding an entry, because a lost response may conceal a successful server commit. A pending ticket is not confirmation of server acceptance.

Old `tiendastock-queue-v1` data has no verifiable account ownership. It is left untouched and is not automatically displayed or submitted in the new version. If the application warns about a legacy queue, stop using that queue, preserve the Windows profile and reconcile its contents against the original account and server history using the previous build or a qualified administrator. Do not upload a local profile or session to GitHub. This revision cannot infer the correct owner or recover entries already lost in earlier versions. Pending sales and local inventory are not encrypted at rest; separate Windows profiles are recommended for shared devices.

Use a fresh source directory for this revision rather than mixing old generated files with the public package. The optional bundled font is not needed: the CSS uses a system fallback. No change to the SQL schema is required for these frontend corrections.
