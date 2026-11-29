# Architecture

`assets/` contains the HTML/CSS/JS frontend, including inventory, sales, cash, team and cloud modules. `src/desktop/HilvaWindows.cs` is based on the original native host, preserving DPAPI session storage, Excel export, WebView2 restrictions, single-instance protection and native tests. The host maps only generated `appcontent/`; its backend host is read from generated configuration rather than hardcoded. Its development profile is separate from the original installation.

`supabase/migrations/` contains the original sequential SQL setup chain plus default privilege hardening. RLS and restricted RPCs protect business data. See the database setup guide for scope and limits.

The pending-sale queue uses a backend/account/business namespace in localStorage. The desktop session envelope includes the configured backend and is stored by the existing DPAPI vault. Pending requests are recorded before network I/O and retain their request ID on retry. The namespace prevents accidental UI disclosure or submission across accounts; it is not an encryption or OS isolation boundary.
