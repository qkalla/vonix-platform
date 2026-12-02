# RED_TEAM — Part A results

| Test | Result | Notes |
|---|---|---|
| No token on protected route | PASS | default-deny preHandler → 401; routeTableSecurity.test.ts iterates ALL ~380 registered routes: every non-allowlisted route returns 401 without a token AND with a foreign/anonymous JWT |
| Anonymous/guest token reads | PASS | guest JWT valid for reads; commits blocked by GUEST_NOT_ALLOWED |
| Expired token | PASS | jwtVerify fails → 401; client refreshes once then clears |
| Revoked token after logout | PASS | refreshSession.revokedAt checked per request in validateAccessClaims |
| Disabled user | PASS | suspendedAt → 403 ACCOUNT_SUSPENDED on ANY request (verified across full route table); client runs full logout + deactivated screen |
| Another user's order id | PASS | routeTableSecurity.test.ts: orders cancel/reviews/feedback, tracking, ride cancel, saved-address patch/delete all return 404 for foreign ids (was 403 — changed to prevent enumeration) |
| Tampered price | PASS (existing) | server recomputes fare/total from quote/tariff; client prices never trusted for creation |
| Replayed idempotency key | PASS (existing) | requireIdempotencyKey on all 3 creation routes (redis dedupe, 409) |
| Double tap Place order | PASS (existing) | idempotency key + quote single-use (food quote DEL on consume) |
| Deep link to protected screen as guest | PASS | Orders tab hidden; activity.tsx redirects + auth guard sheet; pendingIntent restores after login |
| Logout while request in flight | PASS | session epoch bump aborts in-flight fetches; stale-epoch responses throw SessionEpochError and are ignored |
| Airplane mode during sign-in | PASS | api errors propagate; authState stays signedOut; no partial state |
| App killed during sign-in | PASS | pendingIntent persists in AsyncStorage (30 min TTL), restored on next launch via PostAuthResume |
| Clock skew | PASS | JWT exp checked server-side; OTP codes expire server-side (5 min redis TTL) |
| Two devices, one logs out | PARTIAL | logout revokes only the cookie session on that device; other device keeps its session until token expiry/refresh fails. Per spec only "this session" is revoked on logout — acceptable; deactivate revokes ALL sessions |
| Rapid language change during checkout | PASS | i18n is reactive via useLanguage; no module-load string caching added |
| Apple token revoke on deactivate | PASS (code) / PENDING (env) | `authorizationCode` sent at sign-in → exchanged for refresh token → stored AES-256-GCM encrypted → revoked via appleid.apple.com/auth/revoke on deactivate. Requires APPLE_TEAM_ID/KEY_ID/PRIVATE_KEY env vars (MANUAL_STEPS.md); until set the call is skipped by design |
| Guest cart after login | PASS | draftBaskets are device-scoped and survive login (documented behavior) |
