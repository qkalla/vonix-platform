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

## T2 background resume test (both apps)

1. Open Vonix or Vonix Business and wait until the first meaningful screen is ready.
2. Send the app to the background for 10 seconds, then return to the foreground.
3. Repeat the background/foreground cycle 10 times quickly. The app must stay on
   the current screen and must not show the startup splash again.
4. While backgrounded, verify polling and live-data intervals stop. Returning to
   foreground should produce one immediate refresh, not a rapid retry loop.
5. Enable airplane mode, background the app, wait 10 seconds, reconnect and
   foreground. The cached signed-in state must remain; an active network session
   refresh may complete asynchronously.
6. During an active ride or order, do not leave the app; backgrounding may pause
   tracking heartbeats and must reconnect once foregrounded.

---

## Session — Uber UI mode check & brand-token conflict

### 1. Decide the Vonix brand blue (blocks one test + brand-fingerprint rule)
Two specs disagree:

| Source | Blue | Light canvas | Dark canvas |
|---|---|---|---|
| `PROJECT_RULES.md` (protected fingerprint) | `#0066FF` | `#F3F6FA` | `#0B0B0F` |
| Uber-transplant commit `88c5f6f` in `constants/tokens.ts` | `#0057FF` | `#F6F7F9` | `#0A0D12` |

Pick one and I will apply it consistently to `constants/tokens.ts`, the logo
assets if needed, and `components/__tests__/tokensAndUi.test.ts`. The clean
resolution is either:
- **Keep `#0066FF`** (revert only the three constants in `tokens.ts`; keeps the
  brand-fingerprint rule and the committed test green, and the Uber layouts still
  look correct with `#0066FF`).
- **Ratify `#0057FF`** (update `PROJECT_RULES.md` and the token test to
  `#0057FF` / `#F6F7F9` / `#0A0D12`).

### 2. Update the bundled-fallback tests (8 tests in `foodOrders.test.ts`)
The master tasks intentionally removed `bundled_catalog` and moved to a
single server quote. Those 8 tests still assert the old bundled fallback and the
old quote shape. They should be rewritten to the current contract (`quoteId`,
`expiresAt`, `lines`, no bundled fallback). Not done as part of this check
because it is test maintenance for T1/T4/T5 behaviour, outside UI scope.

### 3. Firebase native modules (5 test suites)
`otpService` and related suites import `@react-native-firebase` / native modules
that are not registered under Node. They need mocks or an E2E device run; this is
an environment limitation, not a regression.

### 4. Optional Uber polish still open (verified, still incremental)
The committed transplant extended existing primitives rather than rebuilding
whole screens. These remaining gaps are safe to close without touching logic:
- Home: no `Skeleton` loading state (static grid) and the identity greeting is
  not rendered; category shortcuts still use outline icons in one rail.
- Storefront: confirm the sticky horizontal category tabs and the
  "Organization & legal info" sheet are present in `app/store/[id].tsx`.
- Activity: confirm `Active / Past` segmented tabs and receipt cards.
Each is a contained, logic-preserving edit and can be done on request.
