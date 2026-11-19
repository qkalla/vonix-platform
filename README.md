# Vonix

Vonix is an Expo Router client for passenger rides, moped courier trips,
and cargo delivery. The booking flow uses Redux Toolkit, MapLibre Native,
foreground location, a route/fare API, and a WebSocket booking event stream.

## Run locally

Install dependencies, then start Metro for the already-installed native
development build:

```sh
npm install
npm start -- --clear
```

**Do not open this project in Expo Go.** MapLibre requires native modules that
are not included in Expo Go; doing so causes the `MLRNCameraModule` runtime
error. Install and open the Vonix development build instead. `npm start` and
`npm run start:business` use `--dev-client` so Metro serves the installed native
development app.

The default config launches the Vonix customer app (`com.vonix.app`) at the
passenger tabs. For the separate Vonix Business Xcode workspace
(`com.vonix.business`), use its `VonixBusiness` scheme for the native build and
start its Metro server with:

```sh
npm run start:business -- --clear
```

Do not use Expo prebuild to switch these variants: the client and Business
native projects are separate. The variants have separate Expo names and URL
schemes, iOS bundle IDs, and
Android application IDs while sharing one Expo project slug. Customer builds
route to passenger tabs and guard driver-only screens; Business builds route
to the driver dashboard and guard customer screens. EAS credentials and an EAS
project association must be configured before cloud builds can be submitted.

Build release IPA/AAB artifacts or installable Android APKs with:

```sh
npm run build:vonix:ios
npm run build:vonix:android
npm run build:business:ios
npm run build:business:ios:standalone
npm run build:business:android
```

Android builds use separate internal-distribution APK profiles; iOS builds use
store-distribution IPA profiles. The Business standalone iOS command builds the
checked-in `ios-business` workspace in Release configuration; Release embeds
the JavaScript bundle so the app starts without Metro or the development
server-selection screen. Install/run that Release build from Xcode on a
registered device. Local native run scripts are also available:
`npm run ios`, `npm run android`, `npm run ios:business`, and
`npm run android:business`.

iOS native builds require iOS 16.4 or later. Expo modules are linked through
React Native Community CLI during CocoaPods installation; install dependencies
with `npm install` before running either iOS target.

## Lock-screen order progress

Food and grocery orders create an iOS Live Activity and an Android ongoing
notification in a native development or release build. Android notification
permission is requested when an order is placed. Native project regeneration is
outside the JavaScript build flow; rebuild the corresponding native target after
authorized native module or widget changes.

Delivery ETA and route progress come from the backend's OSRM estimate after a
courier starts the delivery leg. Before that estimate exists, the widget shows
“ETA updating” instead of a made-up countdown. While the app is running, order
status events and tracking refreshes update the native activity/notification;
the operating system continues the displayed ETA countdown while the app is
backgrounded. Remote APNs/FCM pushes for updates while the app is terminated
are not configured by this integration.

Configure these Expo public variables in `.env` or the build environment:

| Variable | Purpose |
| --- | --- |
| `EXPO_PUBLIC_API_BASE_URL` | Vonix API origin, optionally ending in `/v1` (HTTPS in production; HTTP allowed in development) |
| `EXPO_PUBLIC_WS_BASE_URL` | Optional WebSocket origin (WSS in production; defaults to the API host) |
| `EXPO_PUBLIC_SUPPORT_URL` | Optional HTTPS support page opened from Account settings |
| `EXPO_PUBLIC_SUPPORT_EMAIL` | Optional official support email opened in the device mail app |
| `EXPO_PUBLIC_OSRM_TAXI_URL` | Optional HTTPS OSRM-compatible route endpoint ending in `/route/v1/<profile>`; use a Yerevan-tuned production profile |
| `EXPO_PUBLIC_OSRM_MOPED_URL` | Optional HTTPS endpoint with a moped-safe Yerevan routing profile |
| `EXPO_PUBLIC_OSRM_CARGO_URL` | Optional HTTPS endpoint with a cargo-appropriate Yerevan routing profile |

The API URL must be reachable from the device. Do not put private credentials in
`EXPO_PUBLIC_*` variables. Place search, reverse geocoding, restaurant search, traffic-aware durations,
and AMD fares use the configured Vonix API; the client does not send address
queries or coordinates to a third-party geocoder. If an OSRM endpoint is
configured, its route geometry is used for map drawing and its nearest service
is used to snap map-selected points; otherwise the route returned by Vonix is
drawn and map-selected coordinates remain exact. Fare and booking quotes always
remain server-authoritative and are not recalculated from client OSRM results.
The public OSRM demo is only a development fallback; production client builds
do not silently use it. OSRM profiles alone do not provide live traffic: a
production router must also have a current traffic feed or traffic-weighted
routing costs to produce traffic-aware ETAs.

Authenticated API calls use the Vonix API access token stored in SecureStore and
rotate it through the refresh-cookie endpoint; driver and partner app tokens are
not implicitly reused. API requests try `/v1` and fall back to `/api/v1` on 404.
Backend Order tracking is available on the map with an actual Order ID, for
example `/map?orderId=<order-id>`. Existing Vonix ride requests continue using
their separate request-event tracking stream.
OSRM profiles are compiled server-side: the standard `driving` profile does not
automatically provide motorcycle shortcuts, truck restrictions, traffic data,
or live congestion avoidance. Configure distinct moped and cargo endpoints
only after those profiles and their Nearest services are deployed and tested.

Standalone iOS Release builds embed `EXPO_PUBLIC_API_BASE_URL` and
`EXPO_PUBLIC_WS_BASE_URL` at build time. Use the permanent HTTPS/WSS hostname
of a deployed API (for example `api.example.com`) backed by DNS and TLS; do not
build a release against ngrok, a changing IP address, a LAN address, or
`localhost`. The DigitalOcean Compose deployment in `deploy/digitalocean/`
provides the API, persistent PostGIS and Redis volumes, automatic container
restart, and an Nginx/Let's Encrypt path for a fixed API hostname. Rebuild the
Business app after changing its public API host.

### Vonix Business onboarding and verification

The Business app starts with role selection (ride driver, cargo operator,
moped courier, restaurant, Shops/Pharma/Beauty, or Grocery/Supermarket), then uses password sign-in or registration with sequential email
and phone OTPs. Business Release builds require an externally reachable HTTPS
`EXPO_PUBLIC_API_BASE_URL`; a local HTTP address may answer on the development
computer but is rejected by the production iOS client. The backend must also
have a working OTP provider URL and token configured. Without both settings,
registration cannot issue a real SMS and the partner session is not created.
The authentication API must accept the `moped_courier`, `retail_shop`, and
`grocery_store` partner roles alongside `ride_driver`, `cargo_driver`, and
`restaurant`. Retail identity verification captures the owner ID, business
registration, and proof of authority. The mobile repository does not yet
contain retail business registration, catalog, order-dispatch, or store
management APIs. Approved retail partners reach a role-specific workspace,
but catalog, inventory, pharmacy, and order operations remain unavailable
until those authenticated backend services are implemented.

For local OTP testing only, run the backend with `NODE_ENV=development` and set
`OTP_SANDBOX_ALLOWLIST` to comma-separated exact test phone numbers and email
addresses. Allowlisted phone numbers use the fixed code `123456` for partner
registration challenges and bypass Infobip; the challenge response returns this
code for the development app to prefill. Other phone numbers continue through
Infobip, even when `USE_REAL_OTP=true`. Email sandbox behavior still requires
`USE_REAL_OTP=false`, and sandbox registration requires both identities to be
allowlisted. Codes are never written to server logs. The non-routable sample
identity in `backend/.env.example` is intended only for local testing. Restart
the backend after changing its environment. Do not expose development endpoints
that contain real data through a public tunnel.

Phone verification codes are generated and hashed by the backend, stored in
Redis for five minutes, and dispatched through Infobip's SMS API. The
mobile app requests a registration-bound challenge from the partner onboarding
API and submits the entered six-digit code to the backend for verification;
Firebase Phone Auth and Apple APNs entitlements are not part of this flow.
Configure `INFOBIP_BASE_URL`, `INFOBIP_API_KEY`, and `INFOBIP_SMS_SENDER` in the backend
environment. Infobip credentials must remain server-side. Keep the private
delivery endpoint configured for email OTP when email verification is enabled.

| Endpoint | Purpose |
| --- | --- |
| `POST /v1/partner/auth/registrations` | Create a partner application and issue an email OTP challenge |
| `POST /v1/partner/auth/registrations/email/verify` | Verify email, send a phone OTP, and issue the phone challenge |
| `POST /v1/partner/auth/registrations/phone/resend` | Send a new phone OTP for the pending registration |
| `POST /v1/partner/auth/registrations/phone/verify` | Verify the six-digit phone OTP and return a partner session |
| `POST /v1/auth/otp/send` | Send an SMS OTP for an existing account |
| `POST /v1/auth/otp/verify` | Verify an existing account's SMS or email OTP |
| `POST /v1/partner/auth/login` | Sign in with the selected partner role |
| `POST /v1/partner/auth/password/forgot` | Request an OTP for the supplied account identifier and selected delivery channel |
| `POST /v1/partner/auth/password/forgot/verify` | Validate the reset OTP and return a short-lived password-reset token |
| `POST /v1/partner/auth/password/reset` | Change the password using the one-time reset token |
| `POST /v1/identity/verification/sessions` | Create an expiring server-side liveness challenge |
| `POST /v1/identity/verification/sessions/{id}/evidence` | Receive liveness video and role-specific document images |
| `GET /v1/identity/applications/{id}/status` | Return the authoritative identity review status |
The verification API must perform presentation-attack/liveness analysis,
document OCR and authenticity/tamper checks, and face-to-ID comparison on a
trusted server or qualified verification provider. It must reject approval when
any check fails or the match score is below `0.92`. The app validates the
server response and blocks all driver and restaurant dashboards until a fresh
status request confirms approval. Retail identity approval does not activate
store operations until the separate retail business review and dashboard
services exist. Camera capture and client-side checks
cannot make verification “uncheatable.” Do not enable partner dispatch until
these API contracts, server-side checks, access controls, rate limits and audit
logging are deployed and tested.

The moped partner role continues through additional courier onboarding after
identity approval. The courier service expects authenticated endpoints for
document upload, moped application review, courier availability, incoming
deliveries and delivery-state updates. Courier offers must be validated and
accepted atomically by the server, which must enforce the 15 kg package limit,
licensed vehicle/plate approval, insulated-bag priority eligibility, and
identity approval. The client does not manufacture jobs, fares, route
coordinates or successful status transitions. Moped navigation uses the
configured server moped route profile; safe motorcycle shortcuts require a
deployed and tested profile, not merely a client-side route preference.

| Endpoint | Purpose |
| --- | --- |
| `POST /v1/courier/moped/applications` | Submit moped licence, vehicle registration, plate and insulated-bag evidence |
| `GET /v1/courier/moped/dashboard` | Return document status, live delivery offers and active delivery |
| `PATCH /v1/courier/moped/availability` | Set moped courier online/offline |
| `POST /v1/courier/moped/deliveries/{id}/accept` | Atomically accept a valid moped offer |
| `PATCH /v1/courier/moped/deliveries/{id}/status` | Advance pickup/collection/transit/delivery status |

Restaurant endpoints used by the Business app:

| Endpoint | Purpose |
| --- | --- |
| `GET /v1/restaurant/onboarding/status` | Authoritative restaurant-business review gate |
| `POST /v1/restaurant/onboarding` | Submit legal name, tax ID, settlement account, food-safety and business documents |
| `GET /v1/restaurant/kitchen/dashboard` | Kitchen queue, order details, courier ETA/position, daily totals |
| `GET /v1/restaurant/menu` | Restaurant menu sections, dishes, availability and options |
| `POST /v1/restaurant/menu/sections` | Add a menu section |
| `POST /v1/restaurant/menu/items` and `PUT /v1/restaurant/menu/items/{id}` | Create or edit dishes and custom options |
| `PATCH /v1/restaurant/menu/items/{id}/availability` | Sync in-stock/sold-out status to the customer catalog |
| `POST /v1/restaurant/orders/{id}/accept` | Accept an order with prep time and request courier dispatch at 80% |
| `POST /v1/restaurant/orders/{id}/preparing` or `/ready` | Advance kitchen status |
| `POST /v1/restaurant/orders/{id}/handover` | Verify the courier's four-digit handover code server-side |
| `PATCH /v1/restaurant/availability` | Toggle order intake |
| `POST /v1/restaurant/menu/photos/enhance` | Return a processed, secure HTTPS menu-photo URL |

The kitchen refreshes the authenticated dashboard every 10 seconds and plays
the local order chime when a new incoming order appears. The server must
implement the 80%-of-prep-time courier dispatch timer and provide current
courier coordinates/ETA; the client only submits prep time and renders the
server result. Tax IDs, bank accounts, document authenticity, OTPs, QR/OTP
handover, menu persistence and stock synchronization are not implemented by
the mobile repository's backend.

Menu-photo capture is native, but true background removal and studio-lighting
enhancement are delegated to the configured Vonix endpoint above. No local
edge-detection model or segmentation weights are bundled, so the client does
not label an untouched photo as background-removed. The endpoint must return
truthful processing metadata and store images securely.

Search requests carry a language inferred from
the input script (Armenian and Cyrillic are detected) and the current app
language for Latin-script input. The Vonix geocoder must return labels in the
requested language and coordinates with each suggestion. The client stores
results for the 12 most recent queries in device Secure Store for offline
re-use. New offline searches cannot be geocoded without a local geographic
dataset; users can always select coordinates directly on the map.
Without a reachable Vonix API, routing and fare quotes are unavailable instead
of displaying a guessed fare. Map camera movement is limited to initial GPS
centering and changes to the selected pickup/drop-off coordinates.
Offline address autocomplete returns cached suggestions when available. For an
uncached query with no reachable location service, the search panel now offers
a localized retry and a direct way to dismiss search and select an exact map
pin; the client does not invent coordinates from an address string.
Map taps update only the explicitly selected pickup or destination; they do
not advance the target or alter the selected service. Selecting both points
fits their pins in the map viewport, while the booking map recomputes its bottom
camera padding at each booking-sheet snap point. The native map uses MapLibre
with OpenFreeMap vector tiles, an Obsidian/Royal Blue style, and 3D building
extrusions. MapLibre's logo is hidden; the data attribution control stays enabled
because OpenStreetMap data licensing requires visible attribution. OpenFreeMap's
public tile service is not a contractual zero-cost or uptime guarantee; production
traffic should use an appropriately operated tile service.

Live map vehicle artwork uses `Smooth3DVehicleMarker`, which interpolates marker
coordinates over a two-second window and turns artwork along the shortest heading
path. Rendered marker images remain lightweight transparent assets; they are not
runtime GLB models. The native map renderer targets up to 60 frames per second,
subject to device capability and system power management.

`services/fareEstimates.ts` exports ride, package delivery/cargo, and food total
calculators in AMD. Callers must provide Vonix-approved base/rate/weight-bracket
configuration; no tariff defaults are embedded. These estimates are
informational only: the backend remains authoritative for customer quotes and
booking totals.

Maps center on the device location when permission is available, or on route
coordinates selected by the user. Yerevan is the initial viewport when no
location is available.
The Food section uses the Vonix API for its ten-store catalog, localized menus,
menu options, server-calculated checkout quotes, order placement, and delivery
status tracking. The mobile repository contains no restaurant catalog or
fulfillment backend. Validated catalogs and menus received from the API are
cached in the app document directory for offline browsing, with an on-screen
notice when cached data is shown. An uncached catalog/menu still requires the
API. Checkout always requires a fresh server quote and a reachable order
endpoint; cached menu prices are informational and are never used to place an
offline order.
Home service cards, service selectors, and moving vehicle markers use
transparent local renders of the supplied Hyundai Sonata, Buick GL8,
Mercedes-AMG A45 S, electric-tier car, Ford Transit, scooter, ramen, and pizza
assets. Each render is matched to its service class in
[`assets/3d/MODEL-MAP.md`](assets/3d/MODEL-MAP.md). The original GLBs stay in
`assets/3d/`; local PNG renders keep the React Native UI and native map markers
lightweight without adding runtime GLB decoding. Moped uses the supplied PSD
render because no scooter GLB is present. The app does not substitute a car
for a moped or cargo van. Unmatched/unsuitable models are intentionally left
out, and pickup/destination pins remain native custom markers because no pin
models were supplied. The procedural Three.js renderers remain available for
artwork categories without a suitable model asset, with category icons as the
WebGL failure fallback. Food catalog and menu cards prefer server-provided
HTTPS product images and show a local category icon if an image cannot load.

Keyboard-aware layouts use platform-specific `KeyboardAvoidingView` behavior,
iOS keyboard insets, and scrollable form content for address search, delivery
details, profile settings, and checkout. This lets focused fields remain
reachable while the software keyboard is open.

The passenger interface uses the platform system font (San Francisco on iOS)
and scales its map header and booking sheet against the available screen area.
Completed trip history is retained securely on the device across app launches
and is reachable from Profile & Settings. It is not yet account-synced: this
repository has no passenger authentication or server-side passenger history
endpoint. A production account should add authenticated profile, trip-history,
and notification-preference APIs before claiming cross-device synchronization
or server-controlled push notification settings.

On iOS, Account settings supports system, light, and dark appearance; the
selection is persisted with AsyncStorage, the palette uses dynamic iOS colors,
and map styles switch with the selected mode.
The Android client remains dark because its current static style tokens have not
been migrated to runtime palettes. The settings screen hides unsupported
appearance choices instead of presenting controls that do not work.
Notification preferences are saved securely on-device but do not deliver push
notifications; the client has no Expo push registration or authenticated
notification-preference API. About, privacy, and service/fare information is
shown in-app as an accurate client-side summary, not as official legal advice.
Vonix must supply its approved legal entity, support contact, and official
policy URLs before these can be represented as official company/legal details.

The passenger fleet selector presents Vonix Start, Vonix Business, Vonix
Select, Moped Express, Vonix Cargo, and Airport transfer. The current backend
contract only distinguishes `taxi`, `moped`, and `cargo`: the three car tiers
and airport selection therefore use the existing `taxi` service contract until
fleet-class and airport-pricing fields are supported server-side. A flat airport
rate is not advertised or calculated by the client.

## Booking API contract

The client expects these endpoints from a deployed Vonix backend. The route
service is responsible for traffic-aware routing, ETA, and
service-specific fare rules; fare values are returned in Armenian dram (AMD),
not calculated from guessed client-side rates. The routing service may use a
globally configured OSRM deployment for route geometry and distance, and must
apply traffic data and server-side tariffs when returning a final quote.

- `POST /v1/places/autocomplete` accepts
  `{ input, languageCode }` and returns
  `{ suggestions: [{ placeId, label, subtitle, location: { lat, lng } }] }`.
  Each result must use the requested language and include validated global
  coordinates, so selecting it places the map pin without a second lookup.
- `GET /v1/places/reverse?lat={lat}&lng={lng}&languageCode={code}` returns
  `{ location: { lat, lng }, description }` in the requested language.
- `POST /v1/places/restaurants/search` accepts
  `{ input, languageCode, locationBias? }` and returns
  `{ places: [{ id, name, address, location: { lat, lng }, rating? }] }`.
- `GET /v1/food/restaurants?languageCode={code}` returns exactly ten localized
  stores as `{ restaurants: [...] }`: five records with `region: "Yerevan"` and
  five with `region: "Regional Armenia"`. Each record includes a unique `id`,
  localized `name`, `town`, and `address`, an HTTPS `photoUrl`, `rating` from
  zero to five, positive `deliveryMinutes`, and non-negative integer
  `minimumOrderAmd`.
- `GET /v1/food/restaurants/{id}/menu?languageCode={code}` returns
  `{ items: [...] }`. Each menu item includes an HTTPS photo, localized name
  and description, integer `priceAmd`, and option groups describing required
  selection counts and available AMD-priced add-ons. Item and add-on prices
  are validated by the server at checkout.
- `POST /v1/food/orders/quote` accepts
  `{ restaurantId, deliveryLocation, deliveryAddress, languageCode, items }`
  and returns `{ quoteId, itemSubtotalAmd, deliveryFeeAmd, serviceFeeAmd,
  totalAmd, expiresAt }`. The server must return non-negative integer amounts
  whose components sum to `totalAmd`; the client rejects expired or invalid
  quotes. The quote endpoint must enforce minimum order, delivery coverage,
  availability, and all current menu prices.
- `POST /v1/food/orders` accepts
  `{ restaurantId, quoteId, deliveryLocation, deliveryAddress, languageCode,
  items }` and returns `{ id, status, restaurantName, deliveryAddress,
  totalAmd, updatedAt }`. The backend must validate the quote and item/options
  again, atomically place the order, and reject stale quotes or changed prices.
- `GET /v1/food/orders/{id}` returns the current order object in the same shape.
  The client refreshes non-terminal orders every 12 seconds; terminal statuses
  are `delivered`, `cancelled`, and `failed`.

- `POST /v1/routes/quote` accepts
  `{ service, origin: { lat, lng }, destination: { lat, lng }, stops? }`, where
  `stops` is up to six ordered intermediate coordinates for taxi routes. OSRM
  calculates one road route through every waypoint; fare and route geometry
  include the complete journey. It returns
  `{ id, distanceMeters, durationSeconds, fareAmd, routeCoordinates, stops }`.
  `routeCoordinates` is an array of `[longitude, latitude]` points.
- `POST /v1/requests` accepts
  `{ service, origin, destination, quoteId, paymentMethod: "cash", stops?,
  rideOptions? }` and returns `{ requestId, status }`. Stop labels and order
  must match the active quote. Taxi `rideOptions` contain child-seat and pet
  requests, driver instructions, an optional named passenger, and accessibility
  requests. These preferences and route stops are saved with the order and
  exposed to its assigned driver. A selected vehicle can also be targeted by
  including `vehicleOptionId` in this request. A newly created request starts in
  `matching`. Delivery requests additionally include a
  discriminated `deliveryDetails`: moped details contain package type,
  recipient name/phone, apartment/floor and door-to-door choice; cargo details
  contain vehicle class, mover count, packing-material choice and the displayed
  add-on fare. Dispatch must validate these details and calculate/confirm the
  final fare server-side; the displayed add-on amounts are estimates until the
  backend returns its final quote.
- `POST /v1/dispatch/options` accepts
  `{ service, origin, destination, quoteId }` and returns
  `{ options: [...] }`. Each option must contain `id`, `driverName`,
  `driverPhotoUrl` (HTTPS), `smoothRidePercent` (integer 0–100), `vehicle`,
  `etaMinutes` (non-negative integer), and `fareAmd` (non-negative amount).
  A vetted HTTPS `vehiclePhotoUrl` may be included to display the actual offered
  vehicle. The client does not substitute stock imagery or claim a particular
  vehicle model when dispatch has not supplied it.
  These values must come from live dispatch availability; the app does not
  fabricate sample drivers, ratings, ETAs, or fares.
- `DELETE /v1/requests/{requestId}` cancels a request.
- `POST /v1/orders/{orderId}/reviews` accepts a completed-trip driver rating,
  optional comment, and `tipAmd` (0–1,000,000 AMD). The review and tip are
  persisted together; driver earnings include submitted tips.
- `WS /v1/requests/{requestId}/events` streams JSON messages:
  `{ type: "request.status", status }`,
  `{ type: "driver.assigned", driver: { id, name, vehicle, rating }, location }`,
  and `{ type: "driver.location", location: { lat, lng } }`.

Statuses are `matching`, `driver_assigned`, `en_route`, `in_progress`,
`completed`, `cancelled`, and `failed`. The client validates API and event
payloads, applies forward-only transitions through matching, driver assignment,
en route, in progress, and completion, and surfaces unavailable services and
malformed responses to the user.
This workspace contains the mobile client and Vonix backend. A production
deployment still requires configured routing and dispatch providers,
authentication secrets, and the database/Redis services described in the
backend setup guide before live bookings can run.

The Airport service filter is currently presented as an EVN transfer option
but maps to the existing `taxi` quote and dispatch service type. A distinct
airport fare or dispatch category requires backend support.

The configured API contract does not define hotel inventory, travel booking,
biometric liveness attestation, or a driver-rating eligibility policy. The app
does not present simulated hotel reservations or a 3D animation as real
security verification. Hotel booking and driver eligibility must be backed by
dedicated services and server-side enforcement before those capabilities can
be advertised.

## Driver and courier portal

Open `/driver` for the isolated Vonix Business driver route group (or the legacy
`/driver-dashboard` route). Driver sessions use
phone OTP authentication; access and refresh tokens are stored with Expo Secure
Store and are sent only as bearer credentials to the configured API. A driver
account must be provisioned by the Vonix backend. Job offers, earnings,
availability, and active navigation are server data and are never replaced with
sample jobs or guessed fares.

The driver API contract is:

- `POST /v1/driver/onboarding` accepts
  `{ name, phoneNumber, serviceInterest }` and returns
  `{ applicationId, status: "received" }`.
- `POST /v1/driver/auth/otp/request` with `{ phoneNumber }` returns
  `{ challengeId, expiresAt }`.
- `POST /v1/driver/auth/otp/verify` with `{ challengeId, code }` returns
  `{ accessToken, refreshToken }`.
- `POST /v1/driver/auth/refresh` with `{ refreshToken }` returns rotated
  `{ accessToken, refreshToken }`; `POST /v1/driver/auth/logout` revokes a
  refresh token.
- `GET /v1/driver/dashboard` returns
  `{ driver: { id, name, vehicle, vehicleType, vehicleRegistration, serviceTier, online, rating? }, earningsTodayAmd,
  completedTripsToday, recentTrips, activeJob, queuedJob? }`. `queuedJob`
  persists one accepted chain order across app restarts. Only drivers whose
  active route has reached 50% completion or whose OSRM drop-off ETA is under
  three minutes receive chain offers. A queued order is promoted after the
  active order completes or is cancelled. Chained order records include
  `chainRoutes` with the active-trip path and the path from the current
  drop-off to the next pickup, road distances, and ETA for both legs; passengers receive that route metadata over the
  order tracking socket and can reload it from `GET /v1/orders/{orderId}`.
  `PUT /v1/drivers/me/vehicle` sets `vehicleType`, `vehicleRegistration`, and
  `serviceTier`; category changes require the driver to be offline and have no
  active order.
  Active and queued job
  route payloads may include server-provided `maneuvers: [{ instruction,
  distanceMeters }]` and `trafficDelaySeconds` for turn guidance and traffic
  indication; when omitted, the app only
  displays the current pickup/drop-off target and does not invent turn steps. An active job includes the
  offer fields and `status` (`accepted`, `en_route_pickup`, or `in_progress`)
  plus at least two `routeCoordinates` points as `{ lat, lng }`.
- `PATCH /v1/driver/availability` with `{ online }` returns `{ online }`.
- `POST /v1/driver/requests/{requestId}/accept` returns an active job when no
  trip is in progress, or a queued job when the active trip has reached the
  chain eligibility threshold. The queue must be
  persisted and returned as `queuedJob` so accepted chain orders survive a
  restart; the client promotes the queued route after the active job completes;
  `POST /v1/driver/requests/{requestId}/reject` returns success or HTTP 204.
- `PUT /v1/driver/location` accepts `{ lat, lng }` for location updates when
  the live socket is unavailable.
- `WS /v1/driver/events` accepts an `authenticate` message with the driver's
  access token, confirms with `driver.authenticated`, then streams
  `driver.ready` with `{ offers, activeJob?, queuedJob? }`, `offer.created`, `offer.withdrawn`,
  `job.updated`, `job.completed`, `job.cancelled`, and
  `driver.availability` events. During active navigation the client sends
  `driver.location` events with `{ location: { lat, lng } }`.

Offer and trip records use the validated fields implemented in
`services/driverApi.ts`; service values are `taxi`, `moped`, and `cargo`, and
all fares are integer or decimal Armenian Dram amounts supplied by the server.
The driver OTP, authenticated endpoints, and event stream must be implemented
by the deployed Vonix API before a driver can sign in or receive live work.
