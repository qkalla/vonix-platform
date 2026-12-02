# MANUAL_STEPS — Part A

## Apple Developer / Firebase console
- Apple token revocation on deactivate: the app does not store the Apple authorization code, so server-side `/auth/revoke` cannot be called. If Apple requires it for your review, store the Apple `authorizationCode` at sign-in (Part B/C scope) — tracked as a known gap in RED_TEAM.md.
- Firebase: no console changes needed. `getAuth().signOut()` is best-effort; customer auth uses Vonix JWTs, not Firebase sessions.

## Device testing
1. Deploy backend to Render first (see DEPLOY_NOTES.md).
2. Rebuild app (`npx expo run:ios` or EAS) so the new `endAll` Live Activity native function is included.
3. Verify: logout → check Orders tab disappears for guest; deactivate → confirm 401/403 ACCOUNT_SUSPENDED flow shows the deactivated screen.
