# Changelog

## Unreleased — public development preview

- Restored original C# host and portable Windows build; isolated development profile from the original installation.
- Removed private backend configuration and special test-account login from source.
- Included SQL installation chain, AGPL license, third-party notices and setup documentation.
- Rebound HUD click handlers and added local F8 diagnostics without relaxing CSP.
- Scoped pending sales to backend, account and business; saved requests before network I/O and retained their IDs for retries.
- Rejected additional sales at the 50-entry limit without silently truncating existing entries. Preserved unknown-owner legacy queue data for manual reconciliation.
- Bound saved sessions to their backend and added regression tests for queues, session restoration and event binding.
- Documented prior Windows and staging validation and remaining integration checks.

## 0.2.1 (original build 3)

Existing Windows preview supplied as a compiled bundle; no full historical changelog was provided.
