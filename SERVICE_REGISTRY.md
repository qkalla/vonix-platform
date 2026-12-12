# Vonix Service Registry

Canonical ownership map. **Search this file (and `rg`) before creating any new
service, hook, component, route, or table.** If the concern is listed here,
extend the listed owner instead of adding a parallel implementation.

## Surfaces

| Surface | Location | Entry points |
|---|---|---|
| Vonix customer app | `app/`, `components/`, `services/`, `hooks/`, `store/` | `app/_layout.tsx`, `app/index.tsx` |
| Vonix Business app | same tree, `VONIX_APP_VARIANT=business`; `app/business/`, `app/driver/`, `app/dashboard/`, `app/store/`, `app/restaurant-manager/` | `app.config.js`, `ios-business/` |
| Backend API | `backend/src`, `backend/src/routes/`, `backend/prisma/` | `backend/src/server.ts` |
| VONIX OPS | `admin-web/` | `admin-web/index.html` → `admin-web/app.js` |
| Deploy | `render.yaml`, `deploy/`, `eas.json`, `backend/Dockerfile` | — |

## Owned concerns (one owner each)

- **Pricing (all verticals):** `backend/src/pricing.ts` is the production
  pricing owner. `backend/src/merchantDeliveryPricing.ts` is an existing
  delivery-zone helper and must be merged into the pricing owner, not forked.
- **Fares / ride math:** `backend/src/fare.ts`.
- **Food quote client:** `services/foodOrders.ts` (`getFoodCheckoutQuote`).
- **Restaurant/merchant API client:** `services/restaurant.ts`.
- **Auth/lifecycle:** `services/authState.ts`, `store/store.ts`,
  `services/startup.ts`, `backend/src/auth.ts`, `backend/src/accountLifecycle.ts`.
- **Location:** `hooks/useLiveOrigin.ts`, `services/locationSearch.ts`,
  `backend/src/geo/`.
- **Catalog:** `backend/src/catalogCache.ts`, `backend/src/routes/merchants.ts`,
  `backend/src/routes/storefront.ts`, `backend/src/routes/catalog.ts`.
- **Campaign feed:** `services/announcements.ts`,
  `backend/src/routes/appPublic.ts`.
- **Campaign CRUD:** `backend/src/routes/adminEnterpriseOps.ts`.
- **Campaign UI:** `components/CampaignBanner.tsx`,
  `components/home/PromoCarousel.tsx`, `admin-web/app.js`.
- **Category rail:** no shared `CategoryRail` exists yet; extract one existing
  rail rather than adding a duplicate.
- **Saved hook:** no shared `useSaveAction` exists yet; one shared hook and
  Saved dialog is the target, not per-screen copies.
- **i18n:** `services/language.tsx` (locale source of truth, `en`/`ru`/`hy`/`fr`)
  and `components/ui/i18n.ts` (UI string overrides). No second translation
  file set.
- **Design tokens:** `constants/tokens.ts` owns new visual values.
  `constants/Colors.ts` (via `hooks/useThemeColor.ts`), `constants/Theme.ts`,
  and `constants/designSystem.ts` already exist and are still referenced —
  extend them only when a caller requires it; do not introduce another token
  system or copy their values into screens.
- **Shared UI kit:** `components/ui/` (`kit.tsx`, `primitives.tsx`,
  `buttons.tsx`, `inputs.tsx`, `overlays.tsx`, `navigationChrome.tsx`).
- **Optional native probes:** `services/navigationVoice.ts`,
  `services/haptics.ts` (use `requireOptionalNativeModule`).
- **OPS admin client:** `admin-web/app.js` (single file, shared table/modal/
  fetch helpers). `admin-web/partner.js` is the partner portal;
  `admin-web/support-widget.js` is the embedded support widget.
- **Backend route modules (`backend/src/routes/`):** `adminEnterprise.ts`,
  `adminEnterpriseOps.ts`, `adminInsights.ts`, `adminPartners.ts`,
  `adminPortal.ts`, `adminPromotionUploads.ts`, `adminRemoteConfig.ts`,
  `appPublic.ts`, `auth.ts`, `campaigns.ts`, `catalog.ts`, `dispatch.ts`,
  `driverApp.ts`, `driverAuth.ts`, `drivers.ts`, `finance.ts`,
  `fleetStream.ts`, `fleetVehicles.ts`, `foodOrders.ts`, `geoConditions.ts`,
  `identity.ts`, `kycBridge.ts`, `loyalty.ts`, `media.ts`,
  `merchantGraphql.ts`, `merchants.ts`, `mopedCourier.ts`,
  `navigationTts.ts`, `nearbyMerchants.ts`, `orders.ts`, `partnerAuth.ts`,
  `partnerPortal.ts`, `partnerSuite.ts`, `partnerWeb.ts`, `places.ts`,
  `requests.ts`, `routeQuoteKeys.ts`, `routes.ts`, `savedAddresses.ts`,
  `search.ts`, `storefront.ts`, `supportChat.ts`, `tracking.ts`,
  `tripChat.ts`, `verification.ts`. Extend the matching module; never add a
  second route file for the same resource.
- **Cross-cutting backend:** `backend/src/accessControl.ts` (RBAC),
  `backend/src/idempotency.ts`, `backend/src/errors.ts`,
  `backend/src/config.ts`, `backend/src/cache.ts`, `backend/src/db.ts`,
  `backend/src/audit.ts`, `backend/src/fieldCrypto.ts`.
- **Sessions / Active Devices:** `backend/src/sessions.ts` owns device metadata,
  the Redis `revoked_session:<id>` marker, sliding renewal and the
  `/v1/auth/sessions` listing; the guard in `backend/src/accessControl.ts`
  enforces it. Client: `services/sessions.ts` + `components/account/ActiveDevicesScreen.tsx`
  (shared by both apps at `app/account/devices` and `app/settings/devices`).
- **Device headers:** `services/deviceHeaders.ts` (`X-Device-*` from Platform +
  expo-constants) — single source for login/refresh device identity.

## Adding a concern

1. `rg -il "<keyword1>|<keyword2>|<keyword3>"` across `app components services
   hooks store constants backend/src admin-web`.
2. If found: extend it, and note the decision here.
3. If not found: add the smallest module in the correct surface, add the
   owner line here, and list any near-duplicate in `DUPLICATES.md`.
4. Run the gates in `AGENTS.md` before committing.
