# DEPLOY_NOTES — Part A

## Backend changes (deploy order)
1. **Migration** — `prisma migrate deploy` applies
   `20261203000000_apple_refresh_token` (`User.appleRefreshToken TEXT`, nullable,
   stores the AES-256-GCM-encrypted Apple refresh token). Safe to run before or
   with the code deploy; old code ignores the column.
2. **Code deploy** to Render — includes:
   - `POST /auth/deactivate` — re-auth (password or OTP), blocks on active
     orders (409 ACTIVE_ORDERS), sets `suspendedAt`, revokes ALL refresh
     sessions, clears `expoPushToken`, and now revokes the Apple sign-in token
     via `https://appleid.apple.com/auth/revoke` (best-effort, logged).
   - `POST /auth/social` accepts optional `authorizationCode`; for Apple it
     exchanges the code at `appleid.apple.com/auth/token` and stores the
     refresh token encrypted (`appleTokens.ts`). Best-effort — never blocks
     sign-in.
   - `DELETE /routes/push-token` — unregisters device push token on logout.
   - `GET /auth/me` now returns `user.isGuest`.
   - `validateAccessClaims` returns `isGuest`; `suspendedAt` users rejected
     with 403 ACCOUNT_SUSPENDED on every request.
   - **Default-deny preHandler**: every `/api/*` and `/v1/*` route requires a
     valid Vonix JWT except the allowlist (auth endpoints, `/v1/catalog`,
     `/v1/category-icons`, `/v1/search`, `/v1/navigation`, `/v1/security`,
     `/places`, `/geo`, `/merchants/nearby`, `/food/restaurants`, any path
     containing `/webhook`, `POST /routes/quote`).
   - Order creation (`POST /orders`, `POST /requests`, `POST /food/orders`)
     rejects guests (403 GUEST_NOT_ALLOWED); `savedAddresses` routes reject
     guests entirely.
   - Ownership violations on order/ride/address resources now return **404**
     (was 403) to avoid IDOR enumeration.
   - `savedAddresses` max 20, per-user scoping via `clientProfileId`.
   - `app.routeTable` decoration + `onRoute` hook records every registered
     route (used by `test/routeTableSecurity.test.ts`).
3. **New env vars (all optional — features no-op until set)**:
   - `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` — Sign in with Apple
     key (.p8) for token revocation. See MANUAL_STEPS.md.
   - `APPLE_CLIENT_ID` — optional override (defaults to first `APPLE_AUDIENCES`).
   - `APPLE_TOKEN_STORAGE_SECRET` — optional dedicated key for stored Apple
     tokens (falls back to `JWT_ACCESS_SECRET`).
4. **Risk note**: default-deny is enforced at the edge; if any public route was
   missed it will start returning 401 — monitor 401 rates after deploy.
   WebSocket `/api|/v1/tracking` now requires auth (intended).
