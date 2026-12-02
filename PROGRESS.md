# PROGRESS — Part A (sessions, logout, deactivate, guest gating, server enforcement)

- [x] A0 AUTH_MAP.md
- [x] A1 real logout: session epoch + in-flight abort (services/api.ts), backend /auth/logout + DELETE /routes/push-token, Firebase signOut, Live Activity endAll (native), clearAllUserData registry, Redux reset, nav reset to guest Home
- [x] A2 deactivate: POST /auth/deactivate (re-auth password/OTP, active-order block, suspendedAt + revoke all sessions + clear push token), client re-auth dialog, /account-deactivated screen, ACCOUNT_SUSPENDED → full logout flow
- [x] A3 auth state: services/authState.ts (loading/signedOut/signedIn, isGuest-aware via /auth/me), Orders tab hidden for guests, activity.tsx redirect, guest Account tab
- [x] A4 guest gating: services/authGuard.ts + AuthGateSheet bottom sheet, guards on placeFoodOrder, createBooking, savePlace
- [x] A5 pendingIntent: services/pendingIntent.ts (30 min, single-use, nonce), PostAuthResume in root layout restores returnTo + welcome-back toast
- [x] A6 server enforcement: default-deny preHandler + allowlist, isGuest in AccessClaims, GUEST_NOT_ALLOWED on order creation, savedAddresses max 20, DELETE push-token, backend/test/defaultDeny.test.ts
- [x] A7 RED_TEAM.md
- [x] A-gap closure: Apple token revocation on deactivate (authorizationCode → encrypted refresh token → /auth/revoke), full route-table security test (401 no-token/foreign-token, 403 suspended, 403 guest mutations, 404 IDOR across ALL registered routes), ownership 403→404 hardening, guest block on savedAddresses, review/feedback client guards
- [ ] Part B — waiting for command
