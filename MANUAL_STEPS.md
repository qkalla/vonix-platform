# MANUAL_STEPS — Part A

## Apple Developer (required for Apple token revocation on deactivate)
The backend now exchanges the Sign in with Apple `authorizationCode` (sent by the
app at sign-in) for a refresh token and stores it encrypted on the user record.
On account deactivation it calls `https://appleid.apple.com/auth/revoke`.

To enable it, create a **Sign in with Apple key** in the Apple Developer portal
(Certificates, Identifiers & Profiles → Keys → "+" → enable "Sign In with Apple",
download the `.p8` — it can only be downloaded once) and set these Render env
vars:

- `APPLE_TEAM_ID` — your 10-character Apple Team ID
- `APPLE_KEY_ID` — the Key ID of the .p8 (e.g. `ABC123DEFG`)
- `APPLE_PRIVATE_KEY` — full contents of the `.p8` file (paste with real
  newlines, or `\n` escapes — both are accepted)
- `APPLE_CLIENT_ID` — optional; defaults to the first entry of
  `APPLE_AUDIENCES` (`com.vonix.app`). Set it only if you use a Services ID.
- `APPLE_TOKEN_STORAGE_SECRET` — optional; dedicated encryption key for the
  stored Apple refresh token. If unset, `JWT_ACCESS_SECRET` is used.

Until these are set, sign-in works normally and deactivation simply skips the
Apple revoke call (logged, never blocks deactivation).

## Firebase console
- No console changes needed. `getAuth().signOut()` is best-effort; customer auth
  uses Vonix JWTs, not Firebase sessions.

## Device testing
1. Deploy backend to Render first (see DEPLOY_NOTES.md) — includes the
   `appleRefreshToken` migration.
2. Rebuild app (`npx expo run:ios` or EAS) so the new `endAll` Live Activity
   native function and the `authorizationCode` field are included.
3. Verify: logout → Orders tab disappears for guest; deactivate → 401/403
   ACCOUNT_SUSPENDED flow shows the deactivated screen.
