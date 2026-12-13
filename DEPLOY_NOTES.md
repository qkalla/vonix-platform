# DEPLOY_NOTES — Part A

## 2026-12-21 — KYC manual approve/reject/hold validation + Inspect UI

- `verification.ts` `manual-approve` / `reject` / `hold` schemas are now tolerant:
  `accountId` accepts `VNX-…` OR internal ids (`usr_…`, `drv_…`, `mrc_…`, `flt_…`)
  resolved via `resolveAccountId`; `verifiedByWorkerId`, `reason`, `notes`,
  `checklist`, `message`, `reviewerNote` are optional with sensible defaults, so
  an empty/partial body no longer returns 400 `Request validation failed`.
- Approve writes an `AuditLog` row (`verification.manual_approve`) in addition to
  `verificationAudit`, sets `verificationStatus=VERIFIED` + `KycReviewCase.status=APPROVED`.
- `GET /verification/documents/:id/url` now also returns `contentType` so OPS can
  render image thumbnails.
- OPS `admin-web`: `apiErrorMessage` surfaces the specific Zod field errors on a
  400; Inspect drawer replaces the raw JSON dump with structured Applicant /
  Vehicle-or-Business / Source cards (Raw JSON kept in a collapsed <details>);
  `Partners & users` shows KYC scan thumbnails with label + timestamp and a
  click-to-enlarge lightbox (shared `openUrlViewer`).

No migration. No new env vars. No route path changes.

## 2026-12-21 — OFFICE_WALK_IN KYC registration-details fix

- `routes/kycBridge.ts` (submit / Auto-Fill OCR) and `routes/verification.ts`
  (`GET /admin/verification/accounts/:accountId/registration-details`, Inspect)
  no longer throw `REGISTRATION_DETAILS_INVALID` / 500 when an `OFFICE_WALK_IN`
  partner's `opsRegistrationDetailsEncrypted` is null, legacy, or differently
  shaped. They degrade to `{}` via `parseRegistrationDetails` and synthesize a
  usable object from partner/user columns via `synthesizeRegistrationDetails`
  (new `backend/src/registrationDetails.ts`).
- `POST /admin/partners/create-account` now encrypts a complete details object
  (business name, address, geo, owner, phone/email, tax, fleet capacity).
- OPS Verification already maps `type: document.kind`, so uploaded scan photos
  render in "DOCS & SELFIE" (no client change needed).

### Promo route de-duplication (Render boot crash)
- `FastifyError: Method 'GET' already declared for route '/api/promotions/active'`
  came from `promotionRoutes` declaring `GET /active` twice. The signed-in
  `GET /active` + `POST /redeem` moved to a separate `promosRoutes` plugin under
  `/api/promos`, `/api/v1/promos`, `/v1/promos` (the path `services/promoClient.ts`
  already calls). Public `GET /promotions/active` and `POST /promotions/validate`
  unchanged. Allowlist adds `/promos/active` (guest-readable); `redeem` stays authed.

No migration. No new env vars.

## 2026-12-20 — Persistent sessions, strict surge cap, OPS map fallback

### 1. Migration (additive, idempotent — safe to re-run)
- `20261220000000_refresh_session_device_metadata` adds nullable device columns to
  `RefreshSession` (`deviceName`, `deviceModel`, `platform`, `osVersion`,
  `appVersion`, `ipAddress`, `locationLabel`) plus `lastActiveAt TIMESTAMP NOT NULL
  DEFAULT now()` and index `RefreshSession_userId_revokedAt_lastActiveAt_idx`.
  Old code ignores the new columns, so migration and code deploy are independent.

### 2. New/changed endpoints
- `GET /v1/auth/sessions` — active sessions for the caller (`isCurrent` flag).
- `DELETE /v1/auth/sessions/:sessionId` — revoke one device (Postgres + Redis
  `revoked_session:<id>`).
- `DELETE /v1/auth/sessions` — revoke all other sessions.
- `POST /v1/auth/refresh` now also accepts `{ refreshToken }` in the JSON body
  (native apps have no persistent cookie jar) and returns a rotated
  `refreshToken`. The access guard returns `401 code:SESSION_REVOKED` for a
  revoked session.
- Login/refresh responses now include `refreshToken` so the mobile client can
  persist it and refresh without a cookie.

### 3. Behaviour changes
- `REFRESH_TOKEN_TTL_SECONDS` default raised to 365 days (sliding window renewed
  on every refresh).
- Strict surge ceiling `STRICT_SURGE_CEILING = 1.45` in `backend/src/pricing.ts`;
  `fare.ts` `MAX_SURGE_MULTIPLIER` and the zone surge engine are clamped to it.

### 4. New optional env var
- `GEMINI_API_KEY` / `GEMINI_OCR_MODEL` — optional document-OCR provider; the OCR
  endpoint falls back to tesseract.js when unset. No effect until configured.

### 5. OPS
- Fleet/pricing map basemap now renders a Carto Voyager (OSM) raster beneath the
  TomTom night tiles and resizes on tab open (`ResizeObserver` + rAF), so a
  missing/expired TomTom key never yields a black map.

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

---

## 2026-12-19 — Promo-card slots, delivery regions, and the pending deploy

### 1. Migration (MUST run before the new code serves traffic)
- `20261219000000_announcement_promo_slots` adds `Announcement.slot INTEGER` (nullable)
  plus a partial unique index `("placement","slot") WHERE slot IS NOT NULL AND isActive`.
- The Docker image runs `npx prisma migrate deploy` on boot (`backend/Dockerfile` CMD),
  so this applies automatically when the new image starts. It is additive and
  backward-compatible: old rows have `slot = NULL` and keep working.
- `schema.prisma` changes were `prisma generate`-ed locally; `backend/tsc` is clean.

### 2. Why the changes are NOT live yet
`origin/main` tip == `ui-redesign` tip == `c7c74426` (the commit that contains all of
this work). So `git push origin main` is a no-op: Render's `autoDeploy` only rebuilds
when the tracked branch **receives a new commit**. The live site still ran the older
build, which is why https://api.vonixride.live/admin/ showed only the sign-in gate.

To trigger the deploy the owner must either:
- (a) press **Manual Deploy → Deploy latest commit** on the `vonix-api` service in the
  Render dashboard (no secret needed), or
- (b) push any new commit to `main`, or call the Deploy Hook URL with
  `curl -fsS "https://api.render.com/deploy/<hook>"` (the hook URL lives in the Render
  dashboard; it is not in the repo).

### 3. Post-deploy smoke tests
```bash
# 4 live regions -> inServiceArea true
curl -s "https://api.vonixride.live/v1/places/reverse?lat=40.1792&lng=44.4991&languageCode=hy" | head -c 400
curl -s "https://api.vonixride.live/v1/places/reverse?lat=40.7894&lng=43.8475&languageCode=hy" | head -c 400
# outside the 4 regions -> inServiceArea false + "Soon we will arrive in your area."
curl -s "https://api.vonixride.live/v1/places/reverse?lat=39.0&lng=46.5&languageCode=en" | head -c 400
# public header feed returns the 3 ordered slots
curl -s "https://api.vonixride.live/v1/promotions/announcements?placement=FOOD_HEADER&locale=en" | head -c 600
```
Then sign in at https://api.vonixride.live/admin/ → Promotions and confirm the
**Promotions & Header Banners** panel shows Food Header Slot 1/2/3 and Market
Header Slot 1/2/3 with "Empty Promo Card" placeholders.

### 4. Mobile app
The strip now auto-rotates every **4 s** (`AnnouncementBannerStrip`) and still returns
`null` when 0 cards are live, so no empty box appears. The app is a separate build:
the carousel timing change needs a new app build to reach devices.

---

# DEPLOY_NOTES — repo surfaces and gates

Verified against the repository layout. Keep this section current; it is the
map an on-call agent reads first.

## Deploy targets

| Target | Source | How it ships |
|---|---|---|
| `vonix-api` (Render) | `backend/` via `backend/Dockerfile`, blueprint `render.yaml` | Docker image on Render, region Frankfurt, health check `/healthz`, `autoDeploy` from `main` |
| Backend alternative | `deploy/digitalocean/` (setup, TLS, compose, deploy scripts); `deploy/ha/` | Docker Compose on DigitalOcean, HA standby via `deploy/ha/promote-standby.sh` |
| VONIX OPS | `admin-web/` static files served by the backend | Ships with the backend image; no separate build step |
| Vonix app | `app/`, `components/`, `services/`, `constants/`, `assets/`, `app.json`, `app.config.js` | EAS profiles in `eas.json` (`vonix`, `vonix-android`) |
| Vonix Business app | same tree with `VONIX_APP_VARIANT=business`, native `ios-business/` | EAS profiles `vonix-business`, `vonix-business-android`, `business-sandbox`; local release via `npm run build:business:ios:standalone` |

Agents never deploy. Deploys, Render button presses, EAS builds, and database
migrations against production are owner actions recorded in `MANUAL_STEPS.md`.

## Migration policy

- Additive only (new tables, nullable/defaulted columns, indexes). Never edit
  an applied migration.
- Apply order is the directory order under `backend/prisma/migrations/`.
  Record each new migration here with its effect and backward compatibility.
- Migration and code deploy must be independently safe (old code ignores new
  columns; new code tolerates the column before the migration runs).

## Environment

- Never commit secrets. Real values live only in Render/DigitalOcean
  dashboards and local `.env` files (gitignored).
- New variables must be optional and fail closed, documented here by name and
  purpose only. Examples: `backend/.env.example`,
  `deploy/digitalocean/.env.production.example`.

## Pre-merge gates (required, from repo root)

```bash
npx tsc --noEmit
cd backend && npx tsc --noEmit && cd ..
node --check admin-web/app.js
```

Plus targeted backend tests for money/state changes
(`cd backend && npm test -- <pattern>`), and for `admin-web/` changes a real
browser check of console errors and failed network requests
(`.opencode/skills/verify-with-browser/`). Report failures; never bypass them.

## Rollback

1. Revert the code commit on a branch and open a PR (never force-push `main`).
2. Migrations are additive, so a code rollback does not require a schema
   rollback. Leave new tables/columns in place.
3. Invalidate caches only for the affected surface; keep `JWT_*` secrets
   unchanged so sessions are not mass-revoked.
4. Re-run the smoke checks and confirm `/healthz`, one public route, and one
   authenticated route.
