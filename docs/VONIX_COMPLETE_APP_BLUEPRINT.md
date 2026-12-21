# VONIX — COMPLETE APP BLUEPRINT

> Read-only audit of the Vonix monorepo. Every entry cites the real source file.
> Generated for Stitch redesign. No code was modified to produce this document.

---

## 1. Executive Overview & Product Architecture

### 1.1 What the apps are

Vonix is a two-app product built from **one Expo / React Native + TypeScript codebase**, split by the `VONIX_APP_VARIANT` environment variable (`services/appVariant.ts`, `app.config.js`, `eas.json`):

| App | Variant | Bundle ID | iOS project | Entry surfaces |
|---|---|---|---|---|
| **Vonix (Customer)** | `vonix` | `com.vonix.app` / `live.vonixride.app` | `ios/` | `app/(tabs)/*`, `app/services/*`, `app/account/*`, `app/auth/*` |
| **Vonix Business (Partner)** | `business` | `com.vonix.business` / `live.vonixride.business` | `ios-business/` | `app/driver/*`, `app/dashboard/*`, `app/restaurant/*`, `app/restaurant-manager/*`, `app/moped/*`, `app/fleet.tsx`, `app/business/*`, partner-gated routes |

Market: **Armenia, nationwide** — all cities, streets, villages. Currency **AMD `֏`**. Phone format **`+374`**. Locales: **`en`, `ru`, `hy`, `fr`** (`services/language.tsx` — dictionaries at ~line 27 (en), ~1446 (ru), ~2821 (hy), ~3710 (fr); UI-layer overrides in `components/ui/i18n.ts`; Business copy in `services/businessLocalization.ts`).

### 1.2 Product verticals (ServiceTier enum, `backend/prisma/schema.prisma`)

`START`, `COMFORT`, `BUSINESS` (ride tiers), `MOPED_EXPRESS`, `CARGO`, `FOOD_DELIVERY`, `GROCERY`, `PHARMACY` — plus retail/shops surfaces that reuse the store/market pipeline.

### 1.3 Navigation shell

- Root: `app/_layout.tsx` — variant-gated Expo Router `Stack`; loads fonts (`@expo-google-fonts/inter`), theme (`services/theme.tsx`), language, auth gate, splash (`components/AnimatedSplash.tsx`), `AppLifecycleGate`, `VonixErrorBoundary`, push/Live-Activity wiring.
- Customer tabs: `app/(tabs)/_layout.tsx` — **Home** (`index`), **Food** (`food` → `services/restaurants/index`), **Market** (`market` → `services/markets/index`), **Basket** (`basket` → `cart`), **Activity** (`activity`), **Account** (`account`); `profile.tsx` is an alias of `account`. `OrdersTabIcon` polls `getCustomerOrders(20)` for an active-order badge. The custom `TabBar` renders **only** on `/account`, `/food`, `/market`, `/services` paths (per `(tabs)/_layout.tsx` path check) — home/basket/activity hide it.
- Booking engine: `components/ServiceBookingScreen.tsx` (~3,095 lines) is the shared ride/cargo/moped booking surface mounted by `app/services/rides.tsx`, `app/ride-selection.tsx`, `app/services/cargo.tsx`, `app/services/moped.tsx` (via `app/cargo.tsx` / `app/delivery.tsx` aliases) — snap-sheet map UI with `RideOptionsSheet`, `RouteStopsSheet`, `TripRatingSheet`, `DriverStatusCard`, `VehicleOptionCard`, `PlaceCard`.
- Business partner gating: `components/PartnerAccessGate.tsx` wraps driver/restaurant/fleet/merchant screens with `allowedRoles` + `requireBusinessApproval`; roles defined in `services/partnerOnboarding.ts` (`PartnerRole` = `ride_driver | cargo_driver | moped_courier | restaurant | retail_shop | grocery_store | fleet`).

### 1.4 Backend / state truth that constrains UX

- **Single active-order slot per service in the client store**: `store/vonixSlices.ts` keeps one `booking.requestId`-style active booking per vertical — the UI must never assume a queue of simultaneous same-vertical orders; `components/ActiveOrdersStack.tsx` renders the cross-vertical stack instead.
- **Order status enums** (`backend/prisma/schema.prisma`): `OrderStatus` = `REQUESTED, PAYMENT_FAILED_PENDING_RETRY, ACCEPTED, DRIVER_EN_ROUTE, ARRIVED_AT_PICKUP, PREPARING, READY_FOR_PICKUP, READY_FOR_DELIVERY, PICKED_UP, IN_TRANSIT, DELIVERED, COMPLETED, CANCELLED`; `StoreOrderStatus` for commerce orders; courier pipeline in `services/courier.ts` = `accepted → en_route_pickup → arrived → collected → in_transit → delivered`.
- **Client progress state machine**: `services/orderProgressState.ts` maps `(serviceType × status × vehicleType)` → icon/progress/label for banners, tracking, and Live Activities (documented in §7).
- **Server owns money**: prices, fees, ETAs, promos, totals computed backend-side; clients send IDs only (AGENTS.md §2).
- **Push/Live Activities**: `modules/vonix-live-activities` (custom native module, iOS Live Activities + Android ongoing notification) driven by `services/` order state; push via backend routes.
- **Auth**: Firebase Auth (`@react-native-firebase/auth`) + custom OTP (`app/whatsapp-otp.tsx`, `app/auth/email.tsx`), partner sessions via `services/partnerAuth.ts` + `services/partnerOnboarding.ts` (SecureStore keys `vonix.partner.role`, application IDs prefixed `drv`/`mrt`/`usr`).

### 1.5 Admin touchpoints (appendix only)

`admin-web/` (vanilla JS) — OPS console; `app/admin-dispatch.tsx`, `app/admin-verification.tsx`, `app/kyc-offices.tsx`, `app/courier-dispatch.tsx` are in-app admin/merchant surfaces. See §9 for route-file coverage.

---

## 2. Global Visual Design System & Stability Rules (Stitch Foundation)

Source of truth: `constants/tokens.ts` (read in full — 436 lines).

### 2.1 Color tokens

**Light palette** (`LightPalette`):
- background/surface `#FFFFFF`, surfaceMuted/soft `#F3F4F6`, border/divider `#E5E7EB`
- text/ink `#111827`, textMuted/subtle `#6B7280`
- **monochrome ladder**: `monochrome #111827`, `monochromeSoft #F3F4F6`, `monochromePressed #1F2937`, `onMonochrome #FFFFFF`
- blue (Ride only): `primary/blue #0066FF`, `primaryLight/blueLight #3385FF`, `primaryPressed/bluePressed #0052CC`, `primarySoft/blueSoft/blueTint #EBF3FF`, `royal #2563EB`
- semantic: success `#15803D`/soft `#ECFDF3`, warning `#B45309`/soft `#FFFBEB`, danger `#B91C1C`, dangerSurface `#C81E1E`, dangerSoft `#FEF2F2`, disabled `#E2E8F0`/text `#64748B`
- map: `mapPickup #0066FF`, `mapDestination #D34252`; scrim/overlay `rgba(0,0,0,0.4)`

**Dark palette** (`DarkPalette`) — strict monochrome obsidian:
- background `#111113`, surface/surfaceMuted `#1C1C1E`, soft `#28282B`
- text `#FFFFFF`, textMuted/subtle `#9CA3AF`, border/divider `rgba(255,255,255,0.08)`
- monochrome: `#FFFFFF` fill, `monochromeSoft #28282B`, `monochromePressed #3A3A3C`, `onMonochrome #111113`
- blue retained for ride: `primary #0066FF`, `primaryLight #4C91FF`, soft `#232326`
- semantic: success `#4ADE80`/soft `#1C2B22`, warning `#FBBF24`/soft `#332612`, danger `#F87171`/surface `#DC2626`/soft `#361D23`, disabled `#28282B`/text `#9CA3AF`
- map: `mapPickup #FFFFFF` (dark), `mapDestination #D34252`

**Map palettes** (`MapPalette.light/dark`): full cartographic ramps — land, road, roadOutline, park, water `#9DCEE5`(light)/`#20262B`(dark), motorway amber, POI colors — consumed by `components/map/VonixMap.tsx` (MapLibre).

### 2.2 Typography (Inter only — `FontFamilies`)

`Inter_400Regular / 500Medium / 600SemiBold / 700Bold` via `@expo-google-fonts/inter`. Scale (`TypographyTokens`):

| Token | Size/Line | Weight | Notes |
|---|---|---|---|
| screenTitle | 28/34 | 700 | letterSpacing −0.4 |
| storeName | 22/28 | 700 | −0.4 |
| sectionTitle | 20/26 | 700 | −0.3 |
| cardTitle | 16/22 | 600 | −0.1 |
| cardTitleCompact | 15/20 | 600 | −0.1 |
| body | 16/23 | 400 | |
| bodyCompact | 15/21 | 400 | |
| label | 14/20 | 500 | |
| caption | 13/18 | 400 | |
| captionSmall | 12/16 | 500 | |
| vehicleName/Subtitle/Price(+Compact) | 16/13 | 600/500/700 | price variants use `fontVariant: ["tabular-nums"]` |

Global `TabularTextStyle` = `fontVariant: ["tabular-nums"]` — **all prices, ETAs, timers, distances must use tabular-nums** so digits don't jitter.

### 2.3 Spacing / radii / sizes

- **Spacing** (`SpacingTokens`): xxs 4, xs 8, sm 12, md 16, screen 20, lg 24, xl 32, xxl 48.
- **Radii** (`RadiiTokens`): small 8, button 14, search 12, input 12, photo 12, inner 12, card 16, dialog 16, sheet 24, pill 9999, vehicleRow 12, cta 14.
- **Sizes** (`SizeTokens`): touchTarget **44**, buttonHeight 52, ctaHeight 50, inputHeight 50, searchHeight 52, listRowHeight 56, bottomNavHeight 64, topBarHeight 56, vehicleRowHeight 72, vehicleArt 84×52.
- **Press**: `PressTokens` scale 0.97, 120 ms, spring damping 18/stiffness 240.
- **Elevation**: `createFloatingShadow` (soft top shadow for bars), `createElevatedShadow`, `createRaisableShadow`, `createOverlayShadow`, `specularCadre()` 1px cadre borders (light `rgba(0,0,0,0.08)` / dark `rgba(255,255,255,0.10)`).

### 2.4 Vertical color rules

- **Blue `#0066FF` is approved for the Ride/taxi vertical only** — ride pins (`mapPickup`), ride CTAs where semantic, ride accents.
- **Monochrome ink/surface is mandatory** for Cargo, Moped, Food, Market/shops, Pharmacy, Live Activities, all Business surfaces, and all `Switch`/selected-chip states (use `monochrome`/`onMonochrome`, never blue).
- Semantic colors stay restrained: green=online/success, red=destructive/error, amber=warning/paused.

### 2.5 Bottom tab bar rules

- Implemented in `app/(tabs)/_layout.tsx` via `components/ui/navigationChrome.tsx` `TabBar`/`BottomNav`/`HubBottomNav`.
- Tabs: Home, Food, Market, Basket, Activity, Account (Ionicons; `OrdersTabIcon` badge = active order count).
- **Flush bottom edge**: zero dead gap under the bar; `paddingBottom: Math.max(insets.bottom, 10)` inside the bar's own background.
- Bar **visible** on: `/account`, `/food`, `/market`, `/services` (and tab roots per path check in `(tabs)/_layout.tsx`). Bar **hidden** on immersive booking/tracking/map flows (`ServiceBookingScreen`, `order-tracking`, `map`, `search`, checkout, etc.).

### 2.6 Map & pin rules

- `components/map/VonixMap.tsx` (MapLibre), `VonixRoute.tsx` (route polyline via `services/mapRouting.ts` OSRM), `CenterPin.tsx`, `LetterPin.tsx`, `RidePlacePin.tsx`, `MapPin.tsx`, `MapVehicleMarker.tsx`, `Smooth3DVehicleMarker.tsx` (3D vehicle), `NavigationArrowMarker.tsx`.
- Pins are **icon-only**; street-name labels appear only on tap (`PlaceCard` reverse-geocode sheet in `ServiceBookingScreen`).
- Vehicle markers render **only after driver accept with valid GPS** (`MapVehicleMarker` gated on assigned state).
- Attribution `(i)` control must keep clearance from header and map controls; camera bottom padding is clamped so the view never zooms out to regional scale.

### 2.7 4-language layout safety

`ru`, `hy`, `fr` run longer than `en`. Rules: cards/buttons/pills/steppers/tabs must wrap or ellipsize gracefully; no fixed-width single-line labels on primary CTAs; stepper controls keep ≥44pt targets; tab labels use short keys. i18n gaps are listed in §7.4 — `hy` is the weakest locale (318 missing keys).

### 2.8 Anti-pattern blocklist (Stitch must NEVER repeat)

1. Crushed searching-card text beside `LIVE`/`Route` pills.
2. Skeleton shimmer bars replacing an active-order tracking card.
3. Floating headers dropping to bottom or leaving dark gaps at top.
4. Vertically wrapped Home active-order cards (icon/title/address/dot/chevron on separate lines).
5. Generic box icon for Cargo (must be truck) or wrong icons per vertical.
6. Cross-service data leaking (Cargo fare/state inside Ride or Moped).
7. Hardcoded `"Shengavit, Yerevan"` default pickup fallback.
8. Missing bottom nav on Personal/Account tab.
9. Truncated order-tracking step labels.
10. Low-contrast switches or selected chips in Dark/Light.
11. Overlapping CTAs, overlapping swap/search icons, clipped header/map-control buttons.
12. Dead disabled CTA with no visible reason directly above it.

<!-- APPEND:SECTIONS-3-TO-5 -->

---

## 3. Complete Screen Sequence & User Journeys

### 3.1 App 1 — Vonix (Customer)

#### Journey C-J1 — Launch → Auth → Location → Home

```mermaid
flowchart TD
  A[app/index.tsx AppEntry] --> B{Auth state?}
  B -->|guest/signed-out| C[app/welcome.tsx]
  B -->|signed-in| D[Location permission]
  C --> E[app/whatsapp-otp.tsx phone+OTP]
  C --> F[app/auth/email.tsx email+OTP]
  E --> D
  F --> D
  D --> G[app/(tabs)/index.tsx Home]
  G --> H[app/(tabs)/* tabs]
```

1. `app/index.tsx` (`AppEntry`) routes by auth state → `app/welcome.tsx` (hero, service chips, driver-application CTA, error dialog) or tabs.
2. Auth: `app/whatsapp-otp.tsx` (country picker `+374…`, phone → Firebase/OTP code steps) or `app/auth/email.tsx` (email challenge, OTP, reset-password sub-flow `forgotCode`/`sendCode`).
3. Location permission → Home `app/(tabs)/index.tsx`.

#### Journey C-J2 — Ride (Taxi)

```mermaid
flowchart TD
  H[Home search bar] --> LP[app/location-picker.tsx]
  H --> RS[app/services/rides.tsx → ServiceBookingScreen]
  LP --> RS
  RS --> V[VehicleOptionCard tiers START/COMFORT/BUSINESS]
  V --> CF[Confirm footer CTA]
  CF --> SRCH[Searching card + timer]
  SRCH -->|accept| DRV[DriverStatusCard + map marker]
  DRV --> TRIP[NavigateCard / in-trip]
  TRIP --> DONE[app/rate.tsx + TripRatingSheet]
  SRCH -->|cancel| H
  DRV -->|cancel| H
```

Sequence: Home → Location Picker (search `app/search.tsx`, recent/saved places) → `ServiceBookingScreen` (map + snap sheet) → vehicle/tariff selection → confirm → searching (clean card, MM:SS timer, progress bar, `Cancel`/`Details`) → Details sheet (`+ New order` backgrounds the active order) → driver assigned (photo, rating, plate, ETA, Call/Chat) → en route → arrived → in trip → `app/rate.tsx` rating → completed.

#### Journey C-J3 — Cargo

Home → `app/services/cargo.tsx` (alias `app/cargo.tsx`) — booking form: pickup/dropoff, cargo specs, packing, elevator, loaders, recipient, timing, **supply check** (`origin.location.lat/lng` guard) → Order Cargo → searching (monochrome card + Cancel + Details) → assigned → pickup/loading → transit → delivered/complete → cancel flow.

#### Journey C-J4 — Moped Express

Home → `app/services/moped.tsx` (alias `app/delivery.tsx`) — express form: package type, door-to-door, thermal bag, restricted-goods confirmation, delivery window, recipient → Order Delivery → searching → assigned → pickup → en route → delivered → cancel.

#### Journey C-J5 — Food / Restaurants

```mermaid
flowchart TD
  H[Home] --> R[app/(tabs)/food.tsx → services/restaurants/index]
  R --> D[app/store/[id].tsx restaurant detail + menu]
  D --> IT[item sheet / customization]
  IT --> B[app/(tabs)/basket.tsx → cart.tsx]
  B --> CO[app/checkout.tsx]
  CO --> OT[app/order-tracking.tsx live timeline]
  OT --> REV[review]
```

Home → category filters → restaurant list (`services/restaurants/index.tsx`, promo banners) → detail/menu (`store/[id].tsx`) → item customization → cart (`cart.tsx`) → checkout (`checkout.tsx`, promo codes) → order placed → kitchen prep → courier assigned → live tracking (`order-tracking.tsx`, `LiveOrderTimeline`) → delivered → review (`OrderRatingScreen`, `CompletedRideRatingHost`).

#### Journey C-J6 — Market / Grocery / Pharmacy / Retail / Shops

- `app/(tabs)/market.tsx` → `app/services/markets/index.tsx` (markets list, promo banners, `FoodRestaurant` model)
- `app/services/pharmacy/index.tsx` — pharmacy list
- `app/services/shops/index.tsx` + `app/services/shops/[vertical].tsx` — retail verticals
- `app/services/retail.tsx`, `app/services/food.tsx`, `app/services/meals-hub.tsx` — **legacy redirect** stubs
- Same store/cart/checkout/tracking pipeline as food (`store/[id].tsx` is shared).

#### Journey C-J7 — Multi-order / Active Orders Stack

`components/ActiveOrdersStack.tsx` (Home horizontal row of `CustomerOrderSummary` cards, one per vertical) → tap routes to the exact service screen; Details → `+ New order` keeps the active order running in background; `components/FloatingLiveOrderBar.tsx` floats the single active order on Home.

#### Journey C-J8 — Personal / Account

`app/(tabs)/account.tsx` → profile (`account/profile.tsx`), saved places (`account/places.tsx`), points (`account/points.tsx`), payments (`account/payments.tsx`), wallet (`account/wallet.tsx`), devices (`account/devices.tsx` + `settings/devices.tsx`), language (`account/language.tsx`), appearance (`account/appearance.tsx`), notifications (`account/notifications.tsx`), help (`account/help.tsx`), assist (`account/assist.tsx` → `support.tsx`), safety (`account/safety.tsx`), security (`account/security.tsx`), invite (`account/invite.tsx`), favorites (`account/favorites.tsx`), legal (`account/legal.tsx`), about (`account/about.tsx`), delete/deactivate (`account/delete.tsx` → `account-deactivated.tsx`), settings (`app/settings.tsx` — notification prefs, partner role), partner switch surfaces.

### 3.2 App 2 — Vonix Business (Partner)

#### Journey B-J1 — Launch → Auth → Role → KYC

`app/driver/index.tsx` (`VonixBusinessHome`/`PartnerEntry`) → `components/PartnerOnboarding.tsx` (auth steps: intro → roles → phone/email OTP → registration 3 steps → role access artwork) → role cards: `ride_driver`, `cargo_driver`, `moped_courier`, `restaurant`, `retail_shop`, `grocery_store`, `fleet` → post-auth routes: `/moped` (moped courier), `/driver/dashboard` (drivers), restaurant onboarding (`app/restaurant/business-onboarding.tsx` → `components/RestaurantBusinessOnboarding.tsx`), verification gating via `components/PartnerAccessGate.tsx` + `components/PartnerVerificationBlock.tsx` + `components/IdentityVerification.tsx` (KYC documents: GOVERNMENT_ID_FRONT/BACK, DRIVER_LICENSE, VEHICLE_REGISTRATION, SELFIE, DELIVERY_BAG per `DriverDocumentType`).

#### Journey B-J2 — Ride Driver

`app/driver/dashboard.tsx` → `components/DriverBusinessDashboard.tsx` (~5.7k lines: online toggle, incoming `DriverOffer` accept/decline/timeout, earnings card, driver wallet cash-settlement, stats) → active dispatch (`app/driver/active-dispatch.tsx`) → navigate (`components/NavigateCard.tsx`, OSRM via `services/mapRouting.ts`) → stages → fare summary → `app/driver/profile.tsx`.

#### Journey B-J3 — Cargo Driver
Same dashboard, cargo offer details (vehicle/loaders/add-ons), tracking via `services/driverApi.ts` sockets.

#### Journey B-J4 — Moped Courier
`app/moped/index.tsx` (~1.9k lines): availability switch, `CourierOffer` accept, `CourierDeliveryStatus` progression (`accepted→en_route_pickup→arrived→collected→in_transit→delivered` via `advanceMopedDelivery`), QR store-pickup verify (`verifyDriverStorePickup`, `expo-camera`), document upload (`MopedDocumentKind`, license categories), tracking socket `sendMopedLocationOverTrackingSocket`.

#### Journey B-J5 — Restaurant Partner
`app/restaurant/index.tsx` → `components/RestaurantDashboard.tsx` (online toggle, incoming orders, accept/prep-time, earnings/charts) → `app/restaurant/kitchen.tsx` → `components/RestaurantKitchenTerminal.tsx` (kitchen stage pipeline) → `app/restaurant-manager/index.tsx` → `components/RestaurantMenuManager.tsx` (menu CRUD/categories/availability/pricing) → onboarding `app/restaurant/business-onboarding.tsx`.

#### Journey B-J6 — Fleet Owner
`app/fleet.tsx` → `components/FleetOwnerDashboard.tsx` (vehicles, drivers, map, splits, earnings) gated `FLEET_ROLES`, `requireBusinessApproval={false}`.

#### Journey B-J7 — Merchant / Retail dashboards
`app/dashboard/index.tsx` (`RETAIL_ROLES` → shop dashboard), `app/dashboard/[role]/[view].tsx` → `components/PartnerDashboardDetail.tsx` (~3.4k lines generic partner detail), `app/courier-dispatch.tsx` (`MERCHANT_ROLES` — merchant quick-dispatch), `app/business/delivery-zone.tsx` (delivery-zone editor with `RoundStepper`).

#### Journey B-J8 — Shared partner flows
Wallet/earnings (`driver.earnings`, cash settlement wallet in `DriverBusinessDashboard`), history, ratings, support, settings/language/theme, logout — inside dashboard screens + `app/settings.tsx`.

### 3.3 Admin / utility routes (both variants)

`app/admin-dispatch.tsx` (dispatch console, metric cards, polling), `app/admin-verification.tsx` (KYC queue), `app/kyc-offices.tsx` (verification offices list), `app/landing.tsx` (marketing/driver-application landing), `app/map.tsx`, `app/order-tracking.tsx`, `app/search.tsx`, `app/reserve.tsx`, `app/rate.tsx`, `app/trip-chat.tsx`, `app/verification.tsx`, `app/welcome.tsx`, `app/dev/gallery.tsx` (UI kit gallery), `app/+not-found.tsx`, `app/account-deactivated.tsx`.

<!-- APPEND:SECTION-4 -->

---

## 4. Exhaustive Screen-by-Screen Inventory — App 1: Vonix (Customer) + Shared Routes

Format per screen: **ID — Route (`file`)** — purpose/entry → header → body → controls → modals/sheets → states → tab bar.

### 4.1 Entry, Auth & Shell

**C-01 — `/` (`app/index.tsx`)** — `AppEntry`. Routes by auth state: signed-out → `/welcome`; signed-in → `/(tabs)`. No UI of its own (splash/gate handled by `app/_layout.tsx`). Tab bar: n/a.

**C-02 — `/welcome` (`app/welcome.tsx`)** — Welcome/hero. Entry: signed-out launch, logout return. Header: logo (`components/VonixLogo.tsx`, `HeaderLogo.tsx`), animated entrance (`useSplashEntrance`). Body: hero headline, service chips, CTA buttons → `/whatsapp-otp`, `/auth/email`, partner landing `/landing`. Modals: `errorDialog`, toast. States: default, error dialog.

**C-03 — `/whatsapp-otp` (`app/whatsapp-otp.tsx`)** — Phone auth. Steps `phone → code`. Country picker (`COUNTRIES`, default `+374` Armenia), `PhoneNumberInput`, `OTPInput`, Firebase `verificationId`, resend timer. Errors → `errorDialog`/toast. Tab bar: No.

**C-04 — `/auth/email` (`app/auth/email.tsx`)** — Email auth. `ScreenHeader` back; email challenge → OTP step; sub-flows: sign-in, register, **forgot password** (`forgotCode`, `sendCode`, `resetCodeHelp` with channel). On success `router.replace("/(tabs)")`; deactivated → `/account-deactivated`. Tab bar: No.

**C-05 — `/(tabs)` Home (`app/(tabs)/index.tsx`, 727 lines)** — Home dashboard. Header row: location pill (`locationPill` → location picker), header `IconButton`s (notifications/assistant). Discount banner card (`pricetag` icon, promo title/subtitle, close). Greeting `screenTitle`. Search row: `SearchBar` + "Later" schedule chip (`home.later`). `FloatingLiveOrderBar` for the single active order. Body sections: seasonal theme/ambient effect hooks, `recentPlaces`, `savedPlaces`, `promos` (`getActivePromos`), `bannerAnnouncements`, `bottomAnnouncements`, `activePopup` (`AnnouncementPopup`/`AnnouncementPopupModal`), `ActiveOrdersStack`, service tiles (`sectionArtwork`), `CampaignBanner`, `OrderAgainShelf`, `FloatingSponsorPill`. States: `InlineOfflineBanner`, loading skeletons, empty recents, popup modal. Tab bar: **hidden** on home per `(tabs)/_layout` path rule (verify per build — the bar renders only on `/account`, `/food`, `/market`, `/services`).

**C-06 — `/(tabs)/food` (`app/(tabs)/food.tsx` → alias of `app/services/restaurants/index.tsx`)** — Food tab = restaurant list screen (see C-30). Tab bar: **Yes** (food).

**C-07 — `/(tabs)/market` (`app/(tabs)/market.tsx` → alias of `app/services/markets/index.tsx`)** — Market tab = markets list (see C-31). Tab bar: **Yes** (market).

**C-08 — `/(tabs)/basket` (`app/(tabs)/basket.tsx` → alias of `app/cart.tsx`)** — Basket tab = cart (see C-38). Tab bar: **Yes** (basket).

**C-09 — `/(tabs)/activity` (`app/(tabs)/activity.tsx`)** — Order history/activity. `ScreenHeader`; tabs `activity.tabActive` / `activity.tabPast`; order cards → tracking/detail; `OrderAgainShelf` reorder; empty state `orders.noPast`. States: loading, empty, error, offline. Tab bar: **hidden** per path rule (activity not in show-list).

**C-10 — `/(tabs)/account` (`app/(tabs)/account.tsx`)** — Personal/Account hub. Avatar/header, `QuickActionTile` grid (profile, places, points, payments, wallet, devices, language, appearance, notifications, help, safety, security, invite, favorites, legal, about, delete), partner-entry row (Business app switch), sign-out. States: guest vs signed-in, deactivated. Tab bar: **Yes** (account).

**C-11 — `/(tabs)/profile` (`app/(tabs)/profile.tsx`)** — Alias → `account.tsx` (C-10).

**C-12 — `/(tabs)/services` (`app/(tabs)/services.tsx`)** — Services hub. `ScreenHeader title="Services"`; vertical list → rides/cargo/moped/food/market/pharmacy/shops. Tab bar: **Yes** (services path is in show-list).

**C-13 — `/(tabs)/_layout.tsx`** — Tab navigator (not a screen). Ionicons per tab, `OrdersTabIcon` active-order badge polling `getCustomerOrders`, `HubBottomNav`/`TabBar` visibility by pathname, `Redirect` guards for auth/variant.

### 4.2 Location, Search & Map

**C-14 — `/location-picker` (`app/location-picker.tsx`)** — Pickup/dropoff picker. Map (`VonixMap`) + search, recent/saved places, `PinpointPanel`, reverse-geocode `PlaceCard` candidates; returns `Coordinate`/`UniversalAddress` (`location.lat/lng` nesting). States: locating, permission denied, no-results.

**C-15 — `/search` (`app/search.tsx`, 602 lines) — Unified search. Debounced query, recents, saved places, categories/verticals, offer results; timers cleaned on blur. Entry: Home search bar, booking screens. Tab bar: No.

**C-16 — `/map` (`app/map.tsx`, 336 lines) — Full map view. `VonixMap`, route render, pin inspect, navigation chrome; used for order/route inspection.

**C-17 — `/order-tracking` (`app/order-tracking.tsx`)** — Live order tracking. `FoodOrder` fetch, `TrackingConnectionState` (`disconnected`→connected), `LiveOrderTimeline`, driver/courier card, ETA, call/chat, cancel where allowed. States: loading, error+retry, disconnected/reconnecting, delivered.

**C-18 — `/trip-chat` (`app/trip-chat.tsx`)** — In-trip chat with driver/courier. `TripChatState`, message list, composer; socket-driven; error state.

**C-19 — `/rate` (`app/rate.tsx`)** — Post-trip rating. Star rating + optional comment → submit; entry after `COMPLETED`/`DELIVERED`.

**C-20 — `/reserve` (`app/reserve.tsx`)** — Reservation flow (scheduled rides/bookings).

**C-21 — `/verification` (`app/verification.tsx`)** — Verification hub/entry → KYC (`IdentityVerification`) and `/kyc-offices`.

### 4.3 Booking Verticals (shared engine)

**C-22 — `/services/rides` (`app/services/rides.tsx`, 174 lines) → `components/ServiceBookingScreen.tsx`** — Ride booking. Snap-sheet map (3 snaps: peek/half/full), `RIDE_FILTERS`, origin/destination `PlaceCard` targets (`origin|destination|stop`), `RouteStopsSheet` multi-stop, `RideOptionsSheet` (options/fare extras), `VehicleOptionCard` tiers (`START/COMFORT/BUSINESS`), payment sheet (`paymentSheetVisible`), `DriverStatusCard` when assigned, `TripRatingSheet`, `NavigateCard` in-trip, promo input. Confirm footer CTA. States: form, quote loading, searching (timer+progress), assigned, in-trip, completed, cancelled, error/timeout+retry, offline.

**C-23 — `/ride-selection` (`app/ride-selection.tsx`)** — Ride tier pre-selection entry → feeds `ServiceBookingScreen`.

**C-24 — `/services/cargo` (`app/services/cargo.tsx`, 1,768 lines; alias `/cargo` → same)** — Cargo booking + tracking. Form: pickup/dropoff, cargo specs/packing/elevator/loaders, recipient, timing, **supply check** gated on `origin.location.lat/lng`. Order Cargo → **searching card** (monochrome, Cancel + Details, live timer) → assigned → pickup/loading → transit → delivered → cancel. Tracking card states per `orderProgressState` (`loading/confirmed → cube "Loading cargo" 0.3`, transit → bus "Cargo in transit" 0.72`, arrived → check 1.0). `canShowCargoQuote` leak-guard, `viewActiveOrder`, restyled nav bar/switches.

**C-25 — `/services/moped` (`app/services/moped.tsx`, 1,259 lines; alias `/delivery`)** — Moped Express booking + tracking. Form: package type, door-to-door, thermal bag, restricted-goods confirm, delivery window, recipient → Order Delivery → searching → assigned (`bicycle-outline` "Assigning moped"/"Moped on the way") → pickup → en route → delivered → cancel.

**C-26 — `/services/food` (`app/services/food.tsx`)** — **Legacy redirect** stub → restaurants.

**C-27 — `/services/restaurants` (`app/services/restaurants/index.tsx`)** — Restaurant discovery list. `ScreenHeader`, category chips/filters, promo banners (`LiveAnnouncement`), `FoodRestaurant` cards (image, name, rating, ETA, delivery fee), pull-refresh, loading skeleton, error+retry, empty. Entry: Food tab, Home tiles, search. → `/store/[id]`.

**C-28 — `/services/markets` (`app/services/markets/index.tsx`)** — Market/grocery discovery. Same list architecture as restaurants (`FoodRestaurant`, promo banners, `SectionHeader`).

**C-29 — `/services/pharmacy` (`app/services/pharmacy/index.tsx`)** — Pharmacy list. Same commerce-list pattern (`medkit-outline` progress icon per `orderProgressState`).

**C-30 — `/services/shops` (`app/services/shops/index.tsx`)** — Retail shops index. → `/services/shops/[vertical]`.

**C-31 — `/services/shops/[vertical]` (`app/services/shops/[vertical].tsx`)** — Shop list filtered by vertical param (`retail` etc.).

**C-32 — `/services/retail` (`app/services/retail.tsx`)** — **Legacy redirect** stub.

**C-33 — `/services/meals-hub` (`app/services/meals-hub.tsx`)** — **Legacy redirect** stub.

**C-34 — `/services/offers-map` (`app/services/offers-map.tsx`)** — Offers/promos map. Search query, `openNowOnly` toggle, `howItWorksOpen` sheet, offer markers → merchant.

### 4.4 Commerce (store/cart/checkout)

**C-35 — `/store/[id]` (`app/store/[id].tsx`, 1,746 lines)** — Store/restaurant detail + menu. Store hero (image, name, rating, ETA, fee, open status), category tabs, menu item cards (image, name, price AMD `֏`, description, add-ons/customization sheet), branch picker (`BranchLocationPicker`), sticky cart bar (`StickyCartBar`), offer/promo banners. States: loading, error view (`errorTopBar`), closed, empty menu, item sheet.

**C-36 — `/cart` (`app/cart.tsx`; also `/(tabs)/basket`)** — Cart/basket. `ScreenHeader title=cart.title`; line items with quantity `Stepper`, option summaries, promo code entry, price breakdown `PriceRow`, checkout CTA → `/checkout`. States: empty, loading, offline.

**C-37 — `/checkout` (`app/checkout.tsx`, 1,277 lines)** — Checkout. Address selection, delivery instructions, payment method (`account/payments` methods: cash/business), promo apply, order summary, place-order CTA, scheduling. States: quote loading, promo error, payment-failed pending retry (`PAYMENT_FAILED_PENDING_RETRY`), success → tracking.

**C-38 — `components/CheckoutScreen.tsx` (499 lines)** — Shared checkout component used by commerce flows.

**C-39 — `components/ActiveFoodOrdersDrawer.tsx`, `components/OrderAgainShelf.tsx`, `components/PostRideSupportCard.tsx`, `components/CompletedRideRatingHost.tsx`, `components/OrderRatingScreen.tsx`** — Commerce/trip companion components (order drawer, reorder shelf, post-ride support, rating hosts).

### 4.5 Account & Settings subtree

All under `app/account/` with `_layout.tsx`; each uses `TopBar` (back → `/(tabs)/account`) + `SectionHeader`/`ListRow` patterns unless noted.

**C-40 — `/account/profile` (`account/profile.tsx`)** — Edit profile: name, phone, avatar, save; `ui.profile.title`.
**C-41 — `/account/places` (`account/places.tsx`)** — Saved places CRUD: `ui.places.title`, empty state, rows (label + description) → place editor.
**C-42 — `/account/points` (`account/points.tsx`)** — Vonix Points: balance, `ui.points.howTitle`, milestones, details.
**C-43 — `/account/payments` (`account/payments.tsx`)** — Payment methods list: cash (`ui.payments.cashSubtitle`), business (`ui.payments.businessSubtitle`).
**C-44 — `/account/wallet` (`account/wallet.tsx`)** — Wallet: balance, `ui.wallet.promoTitle` promo section.
**C-45 — `/account/devices` (`account/devices.tsx`)** — Active devices (thin route → shared device list).
**C-46 — `/account/language` (`account/language.tsx`)** — Language picker: en/ru/hy/fr rows with native labels.
**C-47 — `/account/appearance` (`account/appearance.tsx`)** — Theme (light/dark/system) selection.
**C-48 — `/account/notifications` (`account/notifications.tsx`)** — Notification prefs toggles: trip updates, offers (`ui.notifications.*Hint`).
**C-49 — `/account/help` (`account/help.tsx`)** — Help center: "Help with a journey" (recent trip / another trip), Support section.
**C-50 — `/account/assist` (`account/assist.tsx`)** — Assist/contact: `ui.help.title`, contact email row → `/support`.
**C-51 — `/account/safety` (`account/safety.tsx`)** — Safety: share-trip auto toggle (`ui.safety.autoShareHint`), emergency contacts CRUD (`ui.safety.contactsTitle`, empty state).
**C-52 — `/account/security` (`account/security.tsx`)** — Security: phone method, local storage/session info, change-credential flows.
**C-53 — `/account/invite` (`account/invite.tsx`)** — Invite friends: `ui.invite.headline`, share/copy referral.
**C-54 — `/account/favorites` (`account/favorites.tsx`)** — Favorite places/merchants list + empty state.
**C-55 — `/account/legal` (`account/legal.tsx`)** — Legal docs viewer.
**C-56 — `/account/about` (`account/about.tsx`)** — About: `ui.about.version`, region row, `ui.about.platform`.
**C-57 — `/account/delete` (`account/delete.tsx`)** — Deactivate/delete account: warning lists (`ui.delete.activeOps`, `unsettledDebt`, `pendingPayout`, `ui.debt.*`), re-auth (`ui.deactivate.reauthRequired`), type-to-confirm (`ui.delete.typeDelete` + placeholder), legal acknowledgement (`ui.delete.legal1-3`), dialogs (`ui.deactivate.dialogTitle`, `ui.permadelete.dialogTitle`) → `/account-deactivated`.
**C-58 — `/account-deactivated` (`app/account-deactivated.tsx`)** — Deactivated account screen → back to `/(tabs)`.
**C-59 — `/settings` (`app/settings.tsx`)** — Global settings: notification preferences object, partner role/profile snapshot, theme, partner entry; toast feedback.
**C-60 — `/settings/devices` (`app/settings/devices.tsx`)** — Device management (push-token devices).

### 4.6 Support, Admin & Utility (shared / both variants)

**C-61 — `/support` (`app/support.tsx`, 1,259 lines)** — Support center: `TopBar`, help categories, chat/email channels, ticket history, `TurnstileChallenge`/`SecurityChallengeHost` gates, attachments. States: loading, error, offline.
**C-62 — `/admin-dispatch` (`app/admin-dispatch.tsx`, 874 lines)** — Admin dispatch console: `MetricCard`s, live order/driver tables, polling timer, assign/reassign actions. Admin-gated.
**C-63 — `/admin-verification` (`app/admin-verification.tsx`, 485 lines)** — KYC verification queue: partner applications, document review, approve/reject.
**C-64 — `/kyc-offices` (`app/kyc-offices.tsx`)** — Verification offices list (`TopBar` fallback `/verification`).
**C-65 — `/landing` (`app/landing.tsx`, 416 lines)** — Marketing/driver landing: header, hero, services grid, driver-application CTA (starts partner onboarding with `DriverService` = taxi/…), footer.
**C-66 — `/courier-dispatch` (`app/courier-dispatch.tsx`, 421 lines)** — Merchant quick-dispatch (Business variant, `MERCHANT_ROLES` gate): create courier order for own deliveries.
**C-67 — `/business/delivery-zone` (`app/business/delivery-zone.tsx`, 660 lines)** — Delivery-zone editor: map polygon/radius, `RoundStepper` controls, save. (Business.)
**C-68 — `/dev/gallery` (`app/dev/gallery.tsx`)** — Dev-only UI kit gallery (`TopBar "UI Kit Gallery"`, demo sections). Not for production nav.
**C-69 — `/+not-found` (`app/+not-found.tsx`)** — 404: `ScreenHeader` + `notFound.title`.
**C-70 — `app/+html.tsx`, `app/_layout.tsx`, `app/services/_layout.tsx`, `app/account/_layout.tsx`, `app/driver/_layout.tsx`, `app/restaurant/_layout.tsx`, `app/restaurant-manager/_layout.tsx`** — Layout/HTML shell files (documented in §1.3; not user screens).

<!-- APPEND:SECTION-5 -->

---

## 5. Exhaustive Screen-by-Screen Inventory — App 2: Vonix Business (Partner)

All partner screens are wrapped in `components/PartnerAccessGate.tsx` (`allowedRoles`, `requireBusinessApproval`) unless noted; `components/PartnerVerificationBlock.tsx` renders pending/rejected/on-hold states; `components/IdentityVerification.tsx` (1,409 lines) is the KYC document-capture flow; `components/BusinessDemoBanner.tsx` marks demo/sandbox data; `components/PartnerOfflineSandbox.tsx` simulates offline offers.

### 5.1 Entry & Onboarding

**B-01 — `/driver` (`app/driver/index.tsx`, 196 lines)** — Business home/entry (`VonixBusinessHome` + `PartnerEntry`). Role-aware landing: signed-out → onboarding; approved partner → dashboard links; pending → verification block. `PartnerDashboardLinks` grid.

**B-02 — Partner onboarding (`components/PartnerOnboarding.tsx`, 2,661 lines; mounted from welcome/landing/driver entry)** — Multi-step flow: intro file flag (`vonix-business-intro-complete.txt`) → **roles** grid (7 role cards with per-role artwork `partnerAccessArtwork`, message/description/highlight i18n keys, `roleIcon`) → auth (phone/email OTP challenges, Firebase) → registration steps 1–3 → role access screen → route: `/moped` (moped_courier), `/driver/dashboard` (drivers), restaurant onboarding (restaurant/retail/grocery), fleet. States: each `AuthStep`, `VerificationStatus` (`not_started|pending|activation_in_process|on_hold|approved|rejected`), OTP resend timer, `CancelRegistrationDialog`.

**B-03 — `/restaurant/business-onboarding` (`app/restaurant/business-onboarding.tsx` → `components/RestaurantBusinessOnboarding.tsx`, 1,214 lines)** — Restaurant/merchant KYC onboarding: business info, documents, bank/payout details, submit → pending review.

**B-04 — `/verification` + `/kyc-offices`** — shared verification hub & offices list (C-21/C-64) — partner-facing too.

### 5.2 Driver dashboards (ride + cargo)

**B-05 — `/driver/dashboard` (`app/driver/dashboard.tsx` → `components/DriverBusinessDashboard.tsx`, 5,776 lines)** — Driver home. Sections: online/offline availability toggle, **incoming offer card** (`DriverOffer`: pickup→dropoff, fare, distance, countdown accept/decline/timeout), earnings card (`earningsTodayAmd`, pending requests, completed today), **driver wallet** (cash debt, dispatch limit, progress track, refresh), stats/history, map (`VonixMap` + `Smooth3DVehicleMarker` + `NavigationArrowMarker` + `VonixRoute`), call/chat (`NavigateCard`), `DriverStaleBadge` (stale GPS warning), `NavigationVoiceSettings`. States: offline, online-searching, offer ringing, active dispatch, wallet error+retry, demo banner.

**B-06 — `/driver/active-dispatch` (`app/driver/active-dispatch.tsx`, `DRIVER_ROLES` gate)** — Active delivery execution: stage stepper (en route → arrived → in trip → complete), navigation card, customer call/chat, POD where required, cancel rules.

**B-07 — `/driver/profile` (`app/driver/profile.tsx`, `DRIVER_ROLES` gate)** — Driver profile: personal info, vehicle, documents status (`DriverDocumentType` list), earnings summary, settings/language/theme, logout.

**B-08 — `/driver/restaurant` (`app/driver/restaurant.tsx`)** — Alias → restaurant dashboard (B-11).

### 5.3 Moped courier

**B-09 — `/moped` (`app/moped/index.tsx`, 1,938 lines)** — Moped courier console. Availability `Switch`, dashboard (`fetchMopedCourierDashboard`), incoming `CourierOffer` accept, active `CourierDelivery` stage machine (`accepted→en_route_pickup→arrived→collected→in_transit→delivered`), **QR store-pickup verification** (`CameraView` + `verifyDriverStorePickup`), document upload (`documents: MopedDocumentKind[]`, license categories), map tracking socket (`sendMopedLocationOverTrackingSocket`, `stopMopedTrackingSocket`), `sendDriverLocation` GPS stream, application submit (`submitMopedCourierApplication`), review status (`CourierReviewStatus`). States: offline, offer, each delivery stage, camera permission, error+retry.

### 5.4 Restaurant partner

**B-10 — `/restaurant` (`app/restaurant/index.tsx`, `RESTAURANT_ROLES` gate)** — Restaurant dashboard route → `components/RestaurantDashboard.tsx` (806 lines): online/availability toggle, incoming orders list, accept + prep-time selector, today's stats/charts (`chartTotalBadge`), earnings, order status management.

**B-11 — `/restaurant/kitchen` (`app/restaurant/kitchen.tsx` → `components/RestaurantKitchenTerminal.tsx`, 1,206 lines)** — Kitchen terminal: order queue, stage pipeline (confirmed→preparing→ready), timers, bump/advance actions, sound/alerts.

**B-12 — `/restaurant-manager` (`app/restaurant-manager/index.tsx` → `components/RestaurantMenuManager.tsx`, 1,301 lines)** — Menu manager: categories CRUD, items CRUD (name/price AMD/description/image), availability toggles, pricing, modifiers.

### 5.5 Fleet owner

**B-13 — `/fleet` (`app/fleet.tsx`, `FLEET_ROLES`, `requireBusinessApproval={false}`)** — Fleet owner portal → `components/FleetOwnerDashboard.tsx` (798 lines): vehicles list, assigned drivers, live map, earnings/splits overview.

### 5.6 Merchant / retail partner dashboards

**B-14 — `/dashboard` (`app/dashboard/index.tsx`, `RETAIL_ROLES` gate)** — Retail partner dashboard home.

**B-15 — `/dashboard/[role]/[view]` (`app/dashboard/[role]/[view].tsx` → `components/PartnerDashboardDetail.tsx`, 3,418 lines)** — Generic partner detail views (earnings, orders, history, settings) parameterized by role/view.

**B-16 — `/dashboard/driver|cargo|moped|restaurant|shop` (`app/dashboard/*.tsx`)** — Alias redirects into the role dashboards above.

**B-17 — `/courier-dispatch`** — see C-66 (merchant quick-dispatch, Business-gated).

**B-18 — `/business/delivery-zone`** — see C-67 (zone editor).

### 5.7 Partner shared components (catalog-level)

`PartnerDashboardLinks` (role link grid), `PartnerAccessGate`, `PartnerVerificationBlock`, `PartnerProfileMenuButton`, `IdentityVerification`, `RestaurantBusinessOnboarding`, `DriverStaleBadge`, `BusinessDemoBanner`, `PartnerOfflineSandbox`, `NavigationVoiceSettings`, `InteractiveSheet`, `AIAssistantSheet` (partner assistant), `MapContent`, `RideMap`.

<!-- APPEND:SECTIONS-6-9 -->

---

## 6. Reusable Component, Card, Pin, Sheet & Live Activity Catalog

### 6.1 UI primitives — `components/ui/`

| Export | File | Purpose |
|---|---|---|
| `AppText` (variants, weights) | `ui/primitives.tsx` | All text; `TextVariant` incl. screenTitle/cardTitle/body/caption |
| `Card`, `Divider`, `Badge`, `StatusPill`/`StatusBadge` | `ui/primitives.tsx` | Surfaces & status chips (tones: neutral/primary/success/warning/danger) |
| `Avatar`, `RatingStars` | `ui/primitives.tsx` | Driver/partner avatars, star ratings |
| `Skeleton`, `SkeletonLoader`, `ShimmerBar`, `ProgressBar`, `Timeline` | `ui/primitives.tsx` | Loading + step timelines (`TimelineItem[]`) |
| `Button`, `PrimaryButton`, `SecondaryButton`, `TextButton`, `DangerButton`, `IconButton`, `RoundIconButton` | `ui/buttons.tsx` | CTAs; heights 50/52/44 per `SizeTokens` |
| `TextField`, `SearchBar`, `OTPInput`, `Chip`, `Checkbox`, `Radio`, `Switch`, `Stepper`, `QuantityStepper` | `ui/inputs.tsx` | Forms; `Switch` uses monochrome tokens (no blue) |
| `BottomSheet`, `Dialog`, `Select`, `Toast` | `ui/overlays.tsx` | Sheets/dialogs/toasts |
| `TopBar`, `SectionHeader`, `ListRow`, `TabBar`, `BottomNav`, `SegmentedControl`, `StickyCartBar`, `EmptyState`, `ErrorState`, `HubBottomNav` | `ui/navigationChrome.tsx` | Chrome & states |
| `PlateBadge`, `AppScreen`, `OfflineNotice`, `ScreenState`, `Section`, `InfoRow` | `ui/kit.tsx` | Plate badges, screen scaffolding, offline banner |
| `useTokens`, `useConnectionRecovery`, `useSplashEntrance`, `VonixMotion` | `ui/` | Theme/motion hooks |
| `AppText as Text`, `Dialog`, `PrimaryButton` re-exports | `ui/index.tsx` | Convenience barrel |

### 6.2 Booking & tracking components

| Component | File | Contract |
|---|---|---|
| `ServiceBookingScreen` | `components/ServiceBookingScreen.tsx` | Shared ride/cargo/moped booking engine; snap-sheet (0/1/2), `PlaceCard` targets, payment sheet, driver card, rating sheet |
| `OrderTrackingCard` | `components/OrderTrackingCard.tsx` (1,659 ln) | Active-order card per vertical; props driven by `orderProgressState` |
| `ActiveOrdersStack` | `components/ActiveOrdersStack.tsx` | Horizontal row of `CustomerOrderSummary` — one card per active vertical |
| `FloatingLiveOrderBar` | `components/FloatingLiveOrderBar.tsx` | Floats single active order on Home |
| `LiveOrderTimeline` | `components/LiveOrderTimeline.tsx` | Horizontal-scrollable stepper, full readable labels |
| `DriverStatusCard` | `components/DriverStatusCard.tsx` | Assigned driver: photo, rating, plate, vehicle, ETA, Call/Chat/Cancel |
| `VehicleOptionCard` | `components/VehicleOptionCard.tsx` | Tariff/vehicle row: artwork, name, subtitle, `vehiclePrice` tabular |
| `RideOptionsSheet` | `components/RideOptionsSheet.tsx` | Ride extras/options sheet |
| `RouteStopsSheet` | `components/RouteStopsSheet.tsx` | Multi-stop editor |
| `TripRatingSheet` | `components/TripRatingSheet.tsx` | In-trip rating sheet |
| `NavigateCard` | `components/NavigateCard.tsx` (910 ln) | Turn-by-turn nav card (OSRM) |
| `PlaceCard` | `components/PlaceCard.tsx` | Reverse-geocoded place sheet (`PlaceCardTarget = origin|destination|stop`) |
| `TripProgressBar`, `OrderStatusIcon` | `components/` | Progress + status iconography |
| `PinpointPanel`, `SearchBar`, `ScreenHeader`, `InteractiveSheet` | `components/` | Map pinpoint + search + headers |

### 6.3 Commerce components

`FoodCategoryArtwork`, `DeliveryVehicleArtwork`, `RideVehicleArtwork`, `MobilityArtwork`, `ModelPreviewArtwork`, `MetallicFrame`, `CampaignBanner`, `AnnouncementPopup(Modal)`, `FloatingSponsorPill`, `OrderAgainShelf`, `ActiveFoodOrdersDrawer`, `PostRideSupportCard`, `CompletedRideRatingHost`, `OrderRatingScreen`, `CheckoutScreen`, `BranchLocationPicker`, `NativeDatePickerField`, `PhoneNumberInput`, `GoogleSignInButton`, `HeaderLogo`, `VonixLogo`, `AnimatedSplash`, `AppLifecycleGate`, `AuthGateSheet`, `SecurityChallengeHost`, `TurnstileChallenge`, `AIAssistantSheet`, `ConnectionRecoveryBanner`, `InlineOfflineBanner`, `ServiceLoadingState`, `ServicePicker`, `SectionIntroTransition`, `CelebrationOverlay`, `CancelRegistrationDialog`, `DriverStaleBadge`, `useLockedPress`.

### 6.4 Map components — `components/map/`

`VonixMap` (MapLibre canvas + `MapPalette`), `VonixRoute` (OSRM polyline), `CenterPin`, `LetterPin`, `RidePlacePin`, `MapPin`, `MapVehicleMarker`, `Smooth3DVehicleMarker`, `NavigationArrowMarker`. Rules: icon-only pins; vehicle markers only post-accept with valid GPS; `(i)` attribution clearance; clamped bottom padding.

### 6.5 Partner components

`PartnerOnboarding`, `PartnerAccessGate`, `PartnerVerificationBlock`, `PartnerDashboardLinks`, `PartnerProfileMenuButton`, `PartnerOfflineSandbox`, `PartnerDashboardDetail`, `DriverBusinessDashboard`, `RestaurantDashboard`, `RestaurantKitchenTerminal`, `RestaurantMenuManager`, `RestaurantBusinessOnboarding`, `FleetOwnerDashboard`, `IdentityVerification`, `BusinessDemoBanner`, `NavigationVoiceSettings`.

### 6.6 Live Activity / Dynamic Island — `modules/vonix-live-activities`

`index.ts` (249 ln) wraps native module `VonixLiveActivities` via `requireOptionalNativeModule` (AGENTS §11 safe). API: `isAvailable()`, `start(orderId, serviceLabel, stateJson)`, `update(orderId, stateJson)`, `end(orderId, finalStatus, stateJson|null)`, `endAll()`.

- `LiveActivityServiceKind`: `ride | food | restaurant | grocery | pharmacy | retail | cargo | moped`
- `LiveActivityOrderStatus`: `SEARCHING | ACCEPTED | ARRIVED | IN_TRIP | COMPLETED | CANCELLED`
- `LiveActivityContent` fields: `orderStatus`, `serviceKind`, `driverName`, `vehicleModel`, `licensePlate`, `etaMinutes`, `etaAt`, `progressRatio` (0–1), `finalPrice`, `distanceLeftMeters`, `stageStartedAt` — all validated before serialization.
- States per vertical derive from `services/orderProgressState.ts` (`resolveOrderProgressVisual`): ride (car-sport, 0.2→0.45→0.72→1.0), moped (bicycle, "Assigning moped"→"Moped on the way"→"Delivered"), cargo (cube/bus, "Loading cargo"→"Cargo in transit"→"Cargo arrived"), restaurant (restaurant/flame → preparing → vehicle → arrived), markets/pharmacy/retail (store icon → picking → packed → on the way → arrived).
- Android fallback: ongoing notification via same module.

<!-- APPEND:SECTIONS-7-9 -->

---

## 7. Complete Order Status State Machine & Copy Glossary

### 7.1 Backend enums (`backend/prisma/schema.prisma`)

- **`OrderStatus`** (ride/cargo/moped/dispatch): `REQUESTED → PAYMENT_FAILED_PENDING_RETRY → ACCEPTED → DRIVER_EN_ROUTE → ARRIVED_AT_PICKUP → PREPARING → READY_FOR_PICKUP → READY_FOR_DELIVERY → PICKED_UP → IN_TRANSIT → DELIVERED → COMPLETED → CANCELLED` (cancel allowed from `REQUESTED`/`ACCEPTED`/`DRIVER_EN_ROUTE`/`ARRIVED_AT_PICKUP` per `backend/src/routes/dispatch.ts` ~line 692 and order routes).
- **`StoreOrderStatus`** (commerce): `PENDING → ACCEPTED → PREPARING → READY_FOR_PICKUP`.
- **`CourierDeliveryStatus`** (`services/courier.ts`): `accepted → en_route_pickup → arrived → collected → in_transit → delivered` (fixed `deliveryProgression` array; `advanceMopedDelivery` walks it).
- **`VehicleType`**: `CAR, MOTORCYCLE, MOPED, VAN, SPRINTER, TRUCK`. **`ServiceTier`**: `START, COMFORT, BUSINESS, MOPED_EXPRESS, CARGO, FOOD_DELIVERY, GROCERY, PHARMACY`.
- **Partner `VerificationStatus`**: `not_started | pending | activation_in_process | on_hold | approved | rejected`.

### 7.2 Status → UI mapping (via `services/orderProgressState.ts` `resolveOrderProgressVisual`)

| serviceType | status | icon | progress | label (EN copy) | cancel? |
|---|---|---|---|---|---|
| ride | searching | locate-outline | 0.20 | "Searching for driver" | yes |
| ride | confirmed/accepted | car-sport-outline | 0.45 | "Driver arriving" | yes (early) |
| ride | in_ride / in_transit | car-sport-outline | 0.72 | "In ride" | no |
| ride | arrived | checkmark-circle | 1.0 | "Arrived" | no |
| moped | searching/confirmed | locate-outline | 0.25 | "Assigning moped" | yes |
| moped | active | bicycle-outline | 0.70 | "Moped on the way" | early only |
| moped | arrived | checkmark-circle | 1.0 | "Delivered" | no |
| cargo | loading/confirmed | cube-outline | 0.30 | "Loading cargo" | early only |
| cargo | transit | bus-outline | 0.72 | "Cargo in transit" | no |
| cargo | arrived | checkmark-circle | 1.0 | "Cargo arrived" | no |
| restaurant | confirmed | restaurant-outline | 0.25 | "Confirmed" | merchant-side |
| restaurant | preparing | flame-outline | 0.50 | "Preparing" | — |
| restaurant | on_the_way | car/bicycle by vehicleType | 0.78 | "On the way" | — |
| restaurant | arrived | checkmark-circle | 1.0 | "Arrived" | — |
| grocery/pharmacy/retail | picking/confirmed | basket/medkit/bag | 0.30 | "Picking items" | — |
| grocery/pharmacy/retail | packed | bag-handle-outline | 0.55 | "Packed" | — |
| grocery/pharmacy/retail | on_the_way | vehicle icon | 0.80 | "On the way" | — |
| grocery/pharmacy/retail | arrived | checkmark-circle | 1.0 | "Arrived" | — |

Payment-failed orders surface `PAYMENT_FAILED_PENDING_RETRY` with retry CTA — never a dead button.

### 7.3 Copy glossary (i18n layers)

- `services/language.tsx`: `t()` core keys — `en` (~line 27), `ru` (~1446), `hy` (~2821), `fr` (~3710). Status/service/home strings.
- `components/ui/i18n.ts`: `tt()`/`ui.*` overrides (account, points, debt, delete, help, devices, welcomeBack, about, appearance…).
- `services/businessLocalization.ts`: `business.*` keys (deliveryZone, partner roles…).
- `services/orderProgressState.ts` labels are **hardcoded EN strings** — flag for i18n pass (report only).

### 7.4 i18n coverage audit (computed: used keys missing per locale)

| Locale | Missing used keys | Worst clusters |
|---|---|---|
| `en` | ~61 | `ui.account.*`, `ui.points`, `ui.delete.*`, `ui.debt.*`, `business.deliveryZone`, `devices.*`, `home.locating`, `checkout.*` |
| `ru` | ~74 | same clusters + `status.cancelled/completed`, `activity.tab*`, `food.hubTitle`, `orders.noPast`, `rating.bannerTitle` |
| `hy` | ~318–468 | **all of the above plus large `ui.*` surface** — weakest locale; several screens will render fallback/raw keys |
| `fr` | ~74 | `ui.points`, `ui.delete.*`, `ui.debt.*`, `business.*` zone keys |

Report-only per task rules; `hy` strings in `services/language.tsx` untouched.

---

## 8. Stitch Redesign Prompt Pack (Generation Checklist)

Generate in batches of 3–5 screens. **Invariants for every batch:** Inter only; exact tokens from §2 (Light `#FFFFFF/#F3F4F6/#111827`, Dark `#111113/#1C1C1E/#FFFFFF`-ink, monochrome ladder, blue `#0066FF` ride-only); radii card 16 / sheet 24 / pill 9999 / button 14; spacing scale; touch targets ≥44pt; tabular-nums on all prices/timers/ETAs; flush bottom tab bar (`paddingBottom: max(insets.bottom,10)`); no card-in-card; bare icons (no tinted icon boxes); no shadows/gradients/glow on cards; no emoji; 4-language wrap-safe layouts.

**Batch C1 — Customer Core Shell:** Home (`(tabs)/index`), Tab Bar, Location Picker (`location-picker`), Active Orders Stack + FloatingLiveOrderBar. *Identical:* header row, location pill, search bar, tab bar. Home shows service tiles → verticals.

**Batch C2 — Ride Vertical:** Booking sheet (`ServiceBookingScreen` ride mode), VehicleOptionCard tiers, Searching card (timer pill + progress + Cancel/Details), Details sheet (+ New order), DriverStatusCard assigned, NavigateCard/in-trip, rate screen. *Blue `#0066FF` accents approved here only.*

**Batch C3 — Cargo Vertical:** Cargo form (`services/cargo`), spec/packing/loaders/recipient sections, supply-check gate, searching card (monochrome), tracking card (cube→bus→check icons), cancel flow. *Strict monochrome — no blue.*

**Batch C4 — Moped Express:** Express form (`services/moped`), package-type chips, thermal/restricted confirms, searching card, tracking (bicycle icon set), delivered state. *Monochrome.*

**Batch C5 — Food & Market:** Restaurants list, Market list, Pharmacy list, Shops index/[vertical], Store detail+menu (`store/[id]`), item customization sheet, Cart, Checkout, Live Timeline (`order-tracking` + `LiveOrderTimeline`). *Store/commerce icon set per vertical (restaurant/flame/basket/medkit/bag).*

**Batch C6 — Customer Account & Utility:** Account hub, Profile edit, Saved Places, Points, Payments, Wallet, Language, Appearance, Notifications, Safety, Security, Invite, Favorites, Legal, About, Help/Assist, Support, Delete/Deactivate, Activity history, Settings, Offers map.

**Batch C7 — iPhone Live Activity & Dynamic Island:** Compact/minimal/expanded/lock-screen for ride (car), cargo (truck), moped (bike), food/restaurant stages — fields per §6.6 (`etaMinutes`, `progressRatio`, `driverName`, `licensePlate`, `finalPrice`). Monochrome surfaces; ride may carry blue accent.

**Batch B1 — Business Auth/KYC:** PartnerOnboarding (intro → roles → OTP → registration), role cards ×7, verification status blocks, IdentityVerification document capture, RestaurantBusinessOnboarding, KycOffices.

**Batch B2 — Driver Ride:** DriverBusinessDashboard (online toggle, offer card w/ countdown, earnings card, wallet), active-dispatch stages, NavigateCard, driver profile/documents.

**Batch B3 — Cargo/Moped Partner:** Moped courier console (availability, offers, stage machine, QR pickup verify, docs), cargo offer details in shared dashboard.

**Batch B4 — Restaurant Partner:** RestaurantDashboard (toggle, orders, prep-time, charts), KitchenTerminal queue/stages, MenuManager CRUD/categories/availability/pricing, delivery-zone editor, courier-dispatch (merchant).

**Batch B5 — Wallet/Account/Fleet:** FleetOwnerDashboard (vehicles/drivers/map/splits), PartnerDashboardDetail views, partner settings/language/theme/logout, dashboard aliases.

---

## 9. Completeness Audit

### 9.1 Route-file coverage

| Bucket | Files | Documented |
|---|---|---|
| `app/**/*.tsx` route files | **94** (+ `+html.tsx` = 95 total under `app/`) | **95/95 — 100%** |
| Customer-dedicated | ~55 | C-01…C-70 (incl. shared) |
| Business-dedicated | ~15 routes + ~20 partner components | B-01…B-18 + §5.7 |
| Shared/utility/admin | ~20 | C-61…C-70, §3.3 |
| Layout/alias/redirect files | 13 (`_layout`s, `cargo.tsx`, `delivery.tsx`, `food.tsx`, `retail.tsx`, `meals-hub.tsx`, `profile.tsx`, `basket.tsx`, `food.tsx` tab, `dashboard/*` aliases) | Covered as aliases in §4/§5 |

### 9.2 Gaps, stubs & single-slot constraints (verified, report-only)

- **Legacy redirect stubs** (no real UI): `app/services/food.tsx`, `app/services/retail.tsx`, `app/services/meals-hub.tsx`, `app/cargo.tsx`, `app/delivery.tsx`, `app/(tabs)/basket.tsx`, `app/(tabs)/food.tsx`, `app/(tabs)/market.tsx`, `app/(tabs)/profile.tsx`, `app/dashboard/{driver,cargo,moped,restaurant,shop}.tsx`, `app/driver/dashboard.tsx` (thin gate), `app/driver/restaurant.tsx`, `app/restaurant/index.tsx` (gate→component).
- **Single active booking slot** per vertical in `store/vonixSlices.ts` — multi-order UX relies on `ActiveOrdersStack` across verticals, not same-vertical queues.
- **`orderProgressState.ts` labels are hardcoded English** — not routed through i18n (affects Live Activities/notifications in ru/hy/fr).
- **i18n gaps**: §7.4 — `hy` missing ~318+ used keys; `en`/`ru`/`fr` ~61–74 each. `ui.*` overrides partially compensate.
- **`app/dev/gallery.tsx`** — dev-only screen, exclude from production nav.
- **Partial/mocked**: `components/PartnerOfflineSandbox.tsx` (offline simulation), `BusinessDemoBanner` (demo data flags), `app/reserve.tsx` (reservation flow — verify backend completeness before Stitch treats as shipping).
- **Market/"Shop"** vertical exists via `services/markets`, `services/shops/[vertical]`, `services/pharmacy`, `services/retail` (redirect) — real, not stubbed, except the two redirect files noted.

### 9.3 Verification

- `git status --short` and `wc -l` run post-write (see session report).
- No app/backend/admin-web/ios/modules/package.json/.env/language.tsx files were modified by this audit.

---
*End of blueprint.*
