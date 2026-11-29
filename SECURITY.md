# Security policy

This repository is a development preview, not a certified production release. Report vulnerabilities to the maintainer privately through GitHub private vulnerability reporting when enabled; do not include credentials or customer information in public issues.

## Boundaries

- Desktop sessions are stored using Windows DPAPI CurrentUser; the saved session envelope identifies its backend. A session without a matching backend is not restored. Browser-only fallback uses localStorage and is not recommended for real cloud credentials.
- Pending sales are namespaced by backend, authenticated account and business. The UI does not load another account's queue. Queues and local inventory are not encrypted at rest and are accessible to someone with access to the Windows profile. Use separate OS accounts on shared devices.
- Staging SQL checks established RLS on seven application tables, no direct anonymous/authenticated table grants, no anonymous public RPC execution, and tested separate businesses and roles using simulated identities. Authenticated SECURITY DEFINER RPCs remain deliberate advisor warnings; authorization logic requires continued review. This is not a complete security audit.
- The packaged WebView host restricts navigation, permissions and remote endpoints. The CSP disallows inline JavaScript. Never weaken these controls to debug the UI.

Never commit secret or service-role keys, SMTP credentials, session files, real customer data, generated build assets or database backups. Configure a separate test backend and test before deploying. Use custom SMTP and short-lived OTPs; do not disable email verification just to make development easier.
