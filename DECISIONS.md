# DECISIONS — Part A

- Reused `suspendedAt` as the disabled flag (already enforced per-request) instead of adding a new column — zero migration.
- Guest commit block implemented server-side via `isGuest` claim check on the 3 order-creation routes (not in validateAccessClaims, so guest reads still work).
- Default-deny implemented as a root `preHandler` hook that calls the same `app.authenticate` (now idempotent per request via `authenticatedByHook` flag) — route-level hooks no-op, single DB validation per request.
- Logout revokes only the current cookie session (spec); deactivate revokes ALL sessions.
- Armenian (hy) translations for the new deactivate/deactivated strings fall back to English pending native review — short auth strings reuse existing `auth.method*` keys.
- Live Activity "end all" added as a native `endAll` function rather than tracking IDs in JS — covers orphaned activities.
- pendingIntent intentionally stores no prices/addresses payloads — only type, returnTo, context label, nonce, timestamp.

- IDOR responses standardized to 404 (ORDER_NOT_FOUND / REQUEST_NOT_FOUND) instead of 403 FORBIDDEN on customer-scoped routes — prevents order-id enumeration; role-gate 403s (driver/merchant/admin) unchanged.
- Apple revocation stores the refresh token AES-256-GCM encrypted in `User.appleRefreshToken` (new nullable column + migration); client sends `authorizationCode` only for Apple; exchange/revoke are best-effort and never block auth flows.
- Route-table test shares ONE buildServer instance per file because app.close() disconnects the shared Redis/Prisma singletons; per-request unique remoteAddress defeats the IP burst limiter.
- `app.routeTable` (onRoute hook) exposes every registered route for security audits.
