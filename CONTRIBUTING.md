# Contributing to Hilva

Hilva’s original code is licensed under [AGPL-3.0-only](LICENSE). By submitting a contribution for inclusion, you agree to license that contribution under AGPL-3.0-only and confirm that you have the rights necessary to do so. Preserve all third-party license notices.

## Workflow (once contributions are enabled)

1. Discuss the proposed change in an issue.
2. Work in a focused branch, keeping unrelated changes separate.
3. Use synthetic data and an isolated test backend. Never include real credentials, personal information or business records.
4. Check JavaScript syntax with `node --check assets/core.js` (repeat for all changed scripts). Run `node --test tests/*.test.cjs` for the included smoke tests.
5. Test affected Windows workflows, both offline and with an authorized test backend when relevant.
6. Describe the change, verification and known limitations in a pull request.

Preserve third-party notices and do not change pricing, stock or permission logic without testing boundary cases. Do not submit compiled Windows binaries as a substitute for source changes.
