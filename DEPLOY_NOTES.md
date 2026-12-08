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

## Render startup crash fix + public config endpoints (2026-12 update)

- **Build fix**: `backend/tsconfig.json` extended `expo/tsconfig.base`, which
  sets `noEmit: true` — `npm run build` compiled nothing, so Render crashed
  with `Cannot find module '.../backend/dist/server.js'`. Added
  `"noEmit": false` + `"noEmitOnError": false`; `npm run build` now emits
  `dist/server.js` (verified locally). **Render start command must point at
  `backend/dist/server.js`** (root dir `backend`) or `dist/server.js` inside
  the backend directory — the Dockerfile `CMD` already does the latter.
- **New public endpoints** (allowlisted in default-deny, no auth required):
  - `GET /v1/app/config` (+ `/api/app/config`, `/api/v1/app/config`) —
    returns `{ config: { promotions, promos, merchantOverrides, banners,
    minAppVersion, latestAppVersion, maintenanceMode, defaultLocale,
    supportedLocales, currency } }`. `banners` is populated from active
    `CampaignBanner` rows (localized copy, theme accent → badgeColor);
    promo/merchant lists are empty so the app keeps its validated fallbacks.
  - `GET /v1/promotions/active` (+ `/api/...` variants) — returns
    `{ promotions: [], promos: [] }`; the client treats an empty list as
    "no remote promos" and keeps launch promos. Both accept optional
    `?audience=`/`?locale=` query params.
- `campaignRoutes` banner query extracted to `listActiveCampaignBanners()`
  and shared with the app-config route (DB errors degrade to empty banners).
- `test/defaultDeny.test.ts` PUBLIC_URLS now covers both new endpoints;
  `routeTableSecurity.test.ts` automatically includes them via
  `isPublicApiPath`.

## Vonix Business partner suite (ui-redesign)

- **New public endpoint** (allowlisted, no auth):
  - `GET /v1/partner/benchmarks` — live Yerevan earning benchmarks per partner role (avg trip/order fare AMD, trips/orders per week, launch commission). Client renders these on the role-selector cards; endpoint degrades to `{ benchmarks: {} }` on DB error so the UI simply hides the line.
- **New authenticated endpoints** (default-deny + role guards):
  - Driver (`/v1/driver/*`): `GET demand-zones`, `GET/POST payouts`, `PATCH dispatch-preferences`.
  - Merchant (`/v1/merchants/*` and `/v1/partner/*` where applicable): promotions CRUD + sponsored toggle, reviews list/reply, store status/settings, staff CRUD, finance statement, analytics KPIs, support tickets.
- **Schema**: new models `MerchantStaff`, `PartnerLedgerEntry`, `PayoutRequest`, `MerchantPromotion`, `PartnerSupportTicket`; new JSON columns `MerchantProfile.storeSettings`, `DriverProfile.dispatchPreferences`; `Review.merchantReply`/`merchantRepliedAt`. **Run `prisma migrate deploy` (or `migrate dev` for local) before/with the Render deploy.**

## T4/T7 campaign targeting and click dedupe

Deploy migrations in this order:
1. `20261218160000_campaign_delivery_zone_targeting`
2. `20261218234500_announcement_click_dedupe`

Then deploy backend code. `/v1/promotions/active` remains public and now
supports `placement`, `service`, `lat`, `lng`, and `locale`; responses are
limited to 4 live announcements and cache for 60 seconds.
