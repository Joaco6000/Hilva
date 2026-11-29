# Publishing checklist

## Source preview

- [x] Original C# and frontend source included.
- [x] Backend configuration generated locally, no private project endpoint or real keys in the prepared source.
- [x] AGPL-3.0-only license and third-party notices included.
- [x] SQL installation chain and provisioning instructions included.
- [x] Prior staging SQL checks and Windows native/HUD checks documented.
- [x] Queue and HUD regression tests included.
- [ ] Repository owner confirms rights to publish original code and checks staged files for private content.
- [ ] Publish source preview and enable private vulnerability reporting; check CI results.

## Before distributing binaries or deploying in production

- [ ] Build current revision on Windows and rerun self-test/smoke-test.
- [ ] Retest OTP, owner/manager/seller, offline queue capacity and recovery, sale/cancellation, backups, cash and Excel export against an independent backend.
- [ ] Test real network interruptions and profile upgrades.
- [ ] Review production auth and backup settings independently.

A public source preview does not imply production readiness or approval for any external developer program.
