# DECISIONS — Part A

- Reused `suspendedAt` as the disabled flag (already enforced per-request) instead of adding a new column — zero migration.
- Guest commit block implemented server-side via `isGuest` claim check on the 3 order-creation routes (not in validateAccessClaims, so guest reads still work).
- Default-deny implemented as a root `preHandler` hook that calls the same `app.authenticate` (now idempotent per request via `authenticatedByHook` flag) — route-level hooks no-op, single DB validation per request.
- Logout revokes only the current cookie session (spec); deactivate revokes ALL sessions.
- Armenian (hy) translations for the new deactivate/deactivated strings fall back to English pending native review — short auth strings reuse existing `auth.method*` keys.
- Live Activity "end all" added as a native `endAll` function rather than tracking IDs in JS — covers orphaned activities.
- pendingIntent intentionally stores no prices/addresses payloads — only type, returnTo, context label, nonce, timestamp.
