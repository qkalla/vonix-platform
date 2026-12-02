# AUTH_MAP — Part A discovery (A0)

## Auth provider(s)
- Vonix-issued JWT access tokens (HS256, `JWT_ACCESS_SECRET`, TTL `ACCESS_TOKEN_TTL_SECONDS`). No Firebase ID tokens are sent to the API; Firebase is only used for Google/Apple native sign-in which the backend exchanges/validates in `POST /auth/social` (Apple JWT against Apple JWKS, Google via tokeninfo).
- Sessions: opaque refresh sessions in `RefreshSession` table (`sid` claim binds access token to session). Cookie `env.REFRESH_COOKIE_NAME` holds `sessionId.secret`.
- Guest sessions: `POST /auth/guest` creates a real `User` row with `isGuest=true`; guests get a normal access token.
- OTP: `/auth/otp/request|send`, `/auth/otp/verify`, `/auth/whatsapp/send-otp`, `/auth/whatsapp/verify-otp` (dev code `123456`). Password login `/auth/login`, register `/auth/register`, reset `/auth/password/reset`, refresh `/auth/refresh`, logout `/auth/logout`, me `/auth/me`.
- All auth routes are mounted at `/api/auth`, `/api/v1/auth`, `/v1/auth`, `/api/v1/vonix/auth` — no `app.authenticate` inside (they issue tokens).

## Token storage / refresh (client)
- `services/api.ts`: access token in **SecureStore** key `vonix.api.accessToken`. Refresh via `POST /auth/refresh` (cookie) inside `requestResponse` on 401 (GET also retries on 403). `clearApiAccessToken()` on terminal 401.
- No proactive refresh timer; reactive only.

## User-scoped storage (client)
SecureStore: `vonix.api.accessToken`, `vonix.passenger.profile`.
AsyncStorage user data: `vonix.passenger.notificationPreferences`, `vonix.passenger.trustedContact`, `vonix.passenger.trustedContactsList`, `vonix.passenger.autoShareTrips`, `vonix.passenger.savedPlaces`, `vonix.passenger.activeTrip`, `vonix.passenger.tripHistory`, `vonix.passenger.recentPlaces`, `vonix.passenger.habits.v1`, `vonix.pendingRideReviews.v1`, `vonix.paymentMethod`, `vonix.food.draftBaskets.v1` (guest cart — device-scoped).
Device-level (keep): language file, theme, `vonix.api.installId`, `vonix.locationSearch.cacheIndex`, `vonix.navVoice.v1`, `vonix.promo.remoteConfig.v1`.
Other-app keys (driver/partner/business demo) not touched by customer logout.
Redux: `store/vonixSlices` — `resetBooking()` exists; booking state hydrated by `components/Layout.tsx`.

## Order / ride / moped / cargo / retail creation points (client)
- `services/vonixApi.ts`: `createBooking` (ride/moped/cargo via `/requests`), `requestRouteQuote` (`/routes/quote`), `getCustomerOrders`, `getBookingStatus`, `cancelBooking`, `submitRideReview`, `submitFoodOrderFeedback`.
- `services/foodOrders.ts`: `placeFoodOrder` → `POST /food/orders/quote` then `/food/orders` (food, grocery, pharmacy, shops, beauty — all merchant orders).
- `services/savedPlaces.ts`: `/addresses` CRUD (syncs backend `SavedAddress`).
- `services/promotions.ts`: promo apply/validate.
- `services/pushRegistration.ts`: `POST /routes/push-token`.
- Live Activities: `services/liveActivity.ts` → `modules/vonix-live-activities` native module (`startLiveActivity`, `updateLiveActivity`, `endLiveActivity`).

## Backend routes & auth status
Route groups registered 3× each under `/api/{suffix}`, `/api/v1/{suffix}`, `/v1/{suffix}` (server.ts:387-415):
auth, verification, driver, courier/moped, identity, drivers, dispatch, merchants, food(storefront+foodOrders), orders, loyalty, campaigns, places, addresses, requests, routes, geo, tracking, concierge, assistant.
Plus: `/api/v1/vonix/auth`, `/api|/v1/moped` compat, `/api|/v1/partner/auth`, `/api|/v1/merchants` graphql, `/api/v1/admin` + `/v1/admin` (admin*), `/v1/partner` (+fleet stream), `/v1/support`, `/partner` web, `/v1/security`, `/v1/navigation`, `/v1` catalog, `/v1/search`, `/api|/v1/verification` ballerine, `/api|/v1/tracking` websocket.
Auth coverage: 55 `authenticate` usages. Files with per-route or plugin `preHandler authenticate`: orders, requests, foodOrders (quote+create+get), savedAddresses, routes (push-token+quote? — quote is guest-allowed), tracking, supportChat, loyalty, campaigns, dispatch, driverApp, drivers, identity, mopedCourier, merchants, partnerPortal, verification, admin*, aiConcierge.
Public (no authenticate): auth, partnerAuth (own flow), catalog, geoConditions, navigationTts, nearbyMerchants (GET /nearby), places, search, storefront (GET /food/restaurants*), partnerWeb, adminPortal (static /admin).
Webhooks verifying own signature: ballerine webhook, driver wallet webhooks (`/driver/wallet/*/webhook`).

## Current logout flow
`clearCustomerSessionAndLocalData(clearAll)` in `components/account/accountStorage.ts`: clears API token + passenger profile (+ optionally notification prefs, trusted contacts, safety share, savedPlaces). Called from `app/(tabs)/account.tsx` (~L123) and `app/account/delete.tsx`. **No backend revoke call, no epoch, no push/LA cleanup, no Redux reset, no nav reset.**

## Current deactivate flow
`app/account/delete.tsx` only clears local data — **no backend call, no re-auth, no active-order check.** User model has `suspendedAt` (rejects via `validateAccessClaims` → 403 ACCOUNT_SUSPENDED) but nothing sets it for self-deactivation.

## Signed-in state
Ad-hoc: `getApiAccessToken()` Boolean — guest tokens count as "signed in" (bug). `/auth/me` does not return `isGuest`.
Tabs: index, activity (Orders), account in `app/(tabs)/_layout.tsx`; no auth gating.
