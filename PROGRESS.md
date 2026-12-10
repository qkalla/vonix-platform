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

# Flagship upgrade — splash gating, Live Activities, multi-ride, Basket TTL

- [x] P1 splash gated on auth hydration: services/authState.ts optimistic SecureStore hydrate (token + passenger profile) + bounded initAuthState in services/startup.ts whenAppReady (7s cap); /auth/me revalidates silently
- [x] P2 Live Activities adaptive light/dark: ios/VonixLiveActivityWidget.swift palette + dynamic island already adaptive; added etaAt countdown (Text(timerInterval:countsDown:)) to lock screen + accepted state; store verticals (restaurant/grocery/pharmacy/retail) headlines + Courier actor; synced modules/ widget copy; etaAt plumbed JS -> native payload -> ContentState
- [x] P3 multi-ride: services/activeRides.ts collection (MAX_ACTIVE_RIDES=5, upsert/remove/load), activeTripStorage exports ACTIVE_TRIP_STATUSES + validator; useBookingFlow mirrors snapshots into collection and prunes on terminal/cancel; backend requests.ts ride-family cap 8 -> 5; rides.tsx resume sheet with Ride 1..5 switcher + Book another + max-reached message
- [x] P4 unified headers: verified ScreenHeader coverage across tab/commerce screens (cart, activity, services, food, markets, pharmacy, shops, retail, restaurants); store/checkout keep custom flagship headers from prior pass
- [x] P5 Basket tab: app/(tabs)/basket.tsx + tab bar entry with live item-count badge; draftBaskets 48h fixed TTL (createdAt/expiresAt persisted, legacy fallback), purgeExpiredDraftBaskets on launch + AppState foreground, validity indicator in cart
- [x] P6 business: role 3D carousel (prior commit), DriverBusinessDashboard + RestaurantKitchenTerminal verified; KDS prepMinutes contract + driver status transitions covered by new tests
- [x] Tests: draftBaskets TTL (7), activeRides cap/resume (4), businessFlows KDS+driver (5) — all pass; tsc 0 errors; eslint 0 errors; jest 246/251 (5 pre-existing failures)

# Vonix Business partner suite — backend + role-selector benchmarks

- [x] Prisma: MerchantProfile.storeSettings Json?, DriverProfile.dispatchPreferences Json?, Review.merchantReply/merchantRepliedAt, MerchantStaff, PartnerLedgerEntry, PayoutRequest, MerchantPromotion, PartnerSupportTicket models added (schema.prisma)
- [x] backend/src/routes/partnerSuite.ts (~600 lines): driver demand-zones, payouts (request/list), dispatch-preferences PATCH; merchant promotions CRUD + sponsored toggle, reviews list + reply, store status/settings, staff CRUD, finance statement, analytics KPIs, support tickets; public GET /v1/partner/benchmarks
- [x] server.ts: partnerSuiteRoutes registered (prefixes /v1/partner, /v1/driver, /v1/merchants) behind default-deny preHandler + role guards; /v1/partner/benchmarks added to PUBLIC_API_PATTERNS
- [x] backend/test/partnerSuite.test.ts: zod schema tests (payout bounds/methods, promotion type requirements, store settings hours, staff/reply shapes) — 4/4 pass; routeTableSecurity exercises all new routes -> 401 unauthenticated
- [x] Frontend: services/partnerBenchmarks.ts client (fetch /v1/partner/benchmarks, fail-silent null); PartnerOnboarding role carousel now shows live "Avg trip/order ≈ ֏" benchmark under highlight chip (en/ru/fr strings; hy falls back to English text); benchmarkTrip/benchmarkOrder keys added to businessLocalization all 4 locales
- [x] Frontend wiring: driverApi.ts +fetchDriverPayouts/requestDriverPayout (idempotency key)/fetchDriverDemandZones/updateDriverDispatchPreferences; restaurantPortal.ts +fetchMerchantAnalytics/Finance/Staff(+add/remove)/Promotions(create+toggle)/Reviews(+reply)/updateMerchantStoreSettings with strict parsers
- [x] PartnerDashboardDetail: new live views — driver Payouts list; merchant Analytics (30-day KPIs, top items, peak hour, cancellation rate), Promotions builder (percent/fixed/free-delivery/promo-code + tap-to-pause), Reviews with public replies, Finance ledger (lifetime gross/commission/net + recent entries + weekly settlements), Staff manager (add manager/kitchen/picker + 4-digit PIN + remove). PartnerDashboardLinks: driver Payouts link; merchant Promotions/Reviews links
- [ ] Migration deploy: run `npx prisma migrate deploy` against target DB before Render deploy

# Partner suite frontend completion + production fixes

- [x] Sponsored placement: MerchantPromotion.sponsored column + idempotent migration 20261106000000_promotion_sponsored; PATCH /v1/merchants/me/promotions/:id {sponsored}; Promotions view shows "Boost with sponsored placement" toggle per promo
- [x] Partner support tickets: POST/GET /v1/partner/support/tickets reuse existing SupportTicket model (generateSupportReferenceId, OPEN status, customerId=userId); PartnerSupportSection in staff view — subject/message form + ticket history
- [x] KYC documents: GET /v1/drivers/me/documents client (fetchDriverDocuments) + DriverDocumentsSection in driver documents view (type/status/submitted/reviewed)
- [x] KDS store status: RestaurantDashboard header chips Open/Busy/Paused/Closed -> PATCH /v1/merchants/me/store {status}
- [x] Auth leak fix: noteGuestSessionToken() persists isGuest flag + emits signedOut the moment /auth/guest issues a token (static import in vonixApi — was dynamic import breaking jest); initAuthState never promotes token-without-cache to signedIn
- [x] Yerevan geocoding: built-in POI/district index + Nominatim fallback in places autocomplete; bounds-retry; SearchBar duplicate ✕ removed, "Set pin on map" card removed (Map button opens full-screen picker)
- [x] Vehicle marker: vehicleMotion.ts forward-bearing helpers (atan2, shortest-angle delta, <8m jitter ignore); Smooth3DVehicleMarker/RideMap/OrderTrackingCard updated
- [x] Gates: tsc 0 errors (app+backend), eslint 0 errors, jest 246/251 (5 pre-existing stale failures: tokensAndUi palette, foodOrders catalog counts)

# Release builds + ride swap + royal blue (partial flagship pass)

- [x] Release iOS builds installed on iPhone 15 Pro: com.vonix.app + com.vonix.business (xcodebuild -configuration Release, devicectl install)
- [x] ios-business Pods regenerated (stale @expo/ui path broke ExpoUI header) — Podfile.lock/pbxproj committed
- [x] Booking swap: swapRouteEndpoints reducer (atomic origin/destination swap + stop reversal + quote invalidation), circular ⇅ button on route card, unit test added (10/10 slice tests pass)
- [x] tokens.colors.royal #2563EB added (light+dark); cargo/moped accents routed through it
- [ ] FLAGSHIP REMAINING: ride dome/rotary-arc/drawer redesign, cargo+moped structural rebuild, food/markets/shops hub + storefront hero/drill-down upgrades — scoped but not implemented this pass

# Step 1: auth-leak audit, 1-tap map, multilingual Yerevan geocoding

- [x] Auth leak audit: guest /auth/guest tokens already map to signedOut (noteGuestSessionToken + isGuest flag from prior commit); verified markSignedIn only fires from explicit OTP/email/social login; requireSignIn gates createBooking/foodOrders/reviews; added regression test (guest token -> signedOut)
- [x] 1-tap Map button: Keyboard.dismiss() + immediate onChooseOnMap; keyboardShouldPersistTaps="always" on SearchBar FlatList, app/search.tsx, ServiceBookingScreen scroll
- [x] Geocoding: backend places.ts — "fr" added to language enums, Nominatim fallback viewbox bias (Yerevan bbox), Armenian+Russian->Latin transliteration for the built-in POI index (su fix so "էրեբունի"->"erebuni"), "Near <street>" composition when OSM lacks house_number; client 120ms debounce + reverseGeocode single retry; "Pinned location" removed everywhere -> search.mapPoint (en/ru/fr, hy fallback)
- [x] Tests: backend places.test.ts 7/7 (hy/ru/erebuni multilingual, fr locale, Near-street reverse); authState guest test; jest 248/253 (5 pre-existing)

# Step 2: Ride curved dome + rotary arc + details drawer (9d7c81e)

- [x] RideArcPicker: parabolic rotary arc of ride tiers (Reanimated scrollX worklets, #2563EB active ring, ETA badge, selection haptic, 3D artwork)
- [x] Curved dome sheet (44px arch, side margins), floating metrics pill (distance/ETA/live AMD fare)
- [x] Details drawer: note-for-driver + quick tags, fare breakdown from server RouteQuote, preferences toggles; footer sliders button; ride stops capped at 3
- [x] Tests: stops add/remove + quote invalidation, authGuard guest-gate suite

# Step 3: Cargo & Moped shared pricing + i18n (52f8907)

- [x] services/deliveryPricing.ts: cargo add-on calculator, moped package fares/ETAs, contract-shaped details builders
- [x] moped.tsx fully i18n'd (was hardcoded English); cargo.tsx on shared module + royal accents
- [x] Tests: pricing matrix, send-mode gating, cargo+moped guest gate
- [!] Contract gaps documented: no S/M/L/XL sizes, no hourly pricing, no marketplace/intercity modes, no promo/PIN — backend has no fields for these

# Step 4: Commerce hubs, storefront hero + sticky header (this commit)

- [x] services/basketQuantities.ts: shared [- 1 +] stepper math (quantityForMenuItem/applyQuantityDelta) used by storefront + shops vertical
- [x] services/storePresentation.ts: rating gate (ratingCount>=5 via formatRatingDisplay), deterministic storeBrandTint, brand-hero detection
- [x] Storefront: collapsible translucent sticky header (Animated scrollY >120px: back, title, ETA·fee, favorite, share); brand-tinted merchant banner for grocery/boutique; inline steppers on Popular shelf; full i18n sweep
- [x] Markets hub: 4-column borderless category grid + market.cat.* i18n (en/ru/fr, hy->en)
- [x] Rating gate fixes: retail StoreCard + food restaurant card now hide rating below 5 reviews
- [x] shops/[vertical] + retail.tsx i18n (search placeholders, empty/error states, View cart)
- [x] Tests: basketQuantities stepper math, rating gate, brand tint determinism (5 tests)
- [!] Not done (contract/UI scope): dedicated store-category drill-down route, Order-again row, Marketplaces-style hub tabs — flagged for follow-up
- [x] Flagship polish follow-up: store listings use full-bleed 16:9 photos, 48px overlapping logos, top-right live ETA pills, gated ratings, and flat delivery metadata; grocery/food/pharmacy category rails are compact and limited to live catalog categories/sections
- [x] Store detail uses a 220px full-bleed cover, 64px logo, flat dot-separated service facts, underline scroll-spy tabs, and tokenized 48px search; product rows are 96px and catalog-only raw locale values are hidden/sanitized without changing cart or API contracts

# Release rebuild (8ad8c7a)

- [x] com.vonix.app Release rebuilt + installed on iPhone 15 Pro (includes Steps 1-4: auth/geocoding, ride dome+arc+drawer, cargo/moped pricing, commerce hubs + storefront)
- [x] com.vonix.business Release rebuilt + installed on same device

# UI redesign program — DESIGN_SPEC passes (Inter, flat surfaces)

- [x] DESIGN_SPEC.md authored at repo root: Inter only, no card-in-card, no icons in tinted squares, no shadows on cards, tokens + components/ui kit only, 21st = visual reference, states required per screen, BACKEND_NEEDS.md for gaps
- [x] Font reverted Plus Jakarta Sans → Inter (tokens.ts FontFamilies, _layout.tsx useFonts + nav fonts map, theme platform label); @expo-google-fonts/plus-jakarta-sans dependency removed; radius tokens kept
- [x] PASS 0 guest gate: verified authGuard + AuthGateSheet (single gate, pendingIntent restore). api.ts gains registerGuestSessionRecovery — guest JWT 401s now silently mint a fresh /auth/guest token and retry once instead of showing "Session expired"; signed-in sessions unchanged ("Session expired" only after refresh fails). Probe guards loading state + signedOutLock so explicit logout never mints guest tokens. Handler registered in vonixApi.ts
- [x] PASS 1 kit: components/ui/kit.tsx finished — AppScreen, OfflineNotice, ScreenState (loading/error/empty/ready), Section, InfoRow, PlateBadge (hex removed); app/dev/gallery.tsx __DEV__-only showcase route
- [x] Tests: api mocks updated (registerGuestSessionRecovery), stale vonixApi driver-payload expectation fixed; jest api/auth/vonixApi/globalRoutes/deliveryBooking/authGuard suites pass; tsc 0 errors
- [x] Order tracking resilience subflow: pause order polling and driver-location subscription while offline or backgrounded; keep last-known order/location visible, show the shared reconnect banner, and refresh immediately on reconnect/foreground
- [x] Checkout quote-integrity subflow: show no local item/fee/total estimates, require a server quote before submission, expose quote failures with retry, and require shopper confirmation after a refreshed quote; stale-quote errors never auto-retry order creation
- [x] Commerce discovery data-integrity subflow: remove fabricated ETA/fee fallbacks from store, market, pharmacy, shop, and search surfaces; hide unknown delivery fees and store availability rather than presenting them as known
- [x] Restaurant partner dashboard route: expose the existing live order queue at `/restaurant` behind the Business-app and restaurant-role gates, resolving the dashboard aliases without duplicating the screen
- [x] Restaurant dashboard state/data-integrity subflow: use shared loading, empty, error, and offline states; read persisted store status instead of defaulting to “open,” and preserve the last confirmed status after update failures
- [x] Driver dashboard resilience subflow: add shared loading, error, empty-trip, and offline states while preserving live driver/dispatch data and retry behavior
- [x] Orders screen state subflow: add shared loading skeletons, offline recovery notice, visible fetch errors, and a refresh action that actually reloads history; include the server total in shared receipt summaries
- [x] Rating integrity subflow: hide zero and non-finite ratings across customer ride/store/tracking and driver profile/partner detail surfaces; no placeholder score is shown
- [x] Post-ride rating input subflow: start without a preselected score, require an explicit 1–5 star choice before submitting, and omit issue/compliment tags until selected
- [x] Ride matching surface polish: remove the tinted icon tile and card shadow from the shared driver-status card; retain tokenized flat border/surface styling
- [ ] Orders tab remains open for verifiable cart restoration from a prior order; current history summaries do not provide the item/menu selection contract needed to safely reconstruct one
- [x] PASS 2 customer flows: ride lifecycle, checkout+tracking, store pages, orders tab — one flow per commit (orders-tab cart restoration stays blocked on the documented backend contract gap above)
- [x] PASS 3 Vonix Business: merchant, driver, fleet — one role per commit

# Fleet Owner portal — first pass

- [x] Added the client `fleet` partner role, secure profile snapshot parsing, and Business-app routing to `/fleet`; existing partner auth, logout, guest recovery, payment, and pricing logic were not changed.
- [x] Added authenticated Fleet API helpers for the existing tenant-scoped overview, vehicle, map, earnings, vehicle-create, and driver-split endpoints. No fleet ID is accepted from the client.
- [x] Added a native Fleet Owner dashboard with live Yerevan map markers, server-backed fleet/driver/vehicle/AMD earnings data, vehicle registration, and split editing for drivers returned by the earnings API; uses the shared kit, tokens, and dark-mode map.
- [x] Loading, empty, error, and offline states are covered. No sample drivers, vehicles, map coordinates, or earnings are inserted.
- [!] Backend gaps logged: Fleet partner sign-in role is not accepted by auth, owner-driven shift assignment is unavailable, and current driver split is omitted for drivers with no completed trip in the earnings period. These remain unimplemented client-side.

# Vonix Business Merchant & Driver UI polish

- [x] Preserved the existing live merchant order queue, store availability controls, menu sold-out management, courier dispatch, driver availability, incoming offers, active navigation, proof-of-delivery, and earnings flows; no duplicate workflow or placeholder data was added.
- [x] Removed card shadows and tinted icon tiles from the shared partner workspace links, merchant/driver detail views, driver offer/navigation surfaces, and menu manager.
- [x] Replaced merchant order-status palette literals with the shared light/dark-aware design tokens and aligned menu availability/error colors to tokens.
- [x] Flattened the incoming-offer card inside its modal sheet to avoid nested cards; existing accept/reject actions and timeout behavior remain unchanged.
- [x] Verified with TypeScript and diff checks. Targeted ESLint reports existing hook/purity errors outside the changed lines in the driver dashboard and partner detail screen.
- [x] 21st.dev inspiration reviewed for delivery progress, courier tracking, and driver dashboard hierarchy; references were adapted to native Expo components and the existing design system.

# Vonix Customer Ride, Checkout & Tracking Polish

- [x] Preserved the existing server-quoted ride lifecycle, payment/quote validation, booking matching, active-trip routing, and explicit post-ride rating flow.
- [x] Flattened ride tier and option surfaces to tokenized borders, surfaces, and selected states; removed card shadows and tinted icon tiles from booking, navigation, and tracking surfaces.
- [x] Kept checkout submission behind `requireSignIn`; verified guest booking and checkout guard coverage without changing auth, payment, or API contracts.
- [x] Kept live driver/courier payloads authoritative, including vehicle registration and phone where available; existing Call, chat, and Trip Discussion actions remain wired.
- [x] Reused token colors for order status, warnings, cancellation, and live tracking, with the existing offline/error/loading behavior intact.
- [x] TypeScript passed; focused auth-guard and order-tracking tests passed (9/9).
- [!] `foodOrders.test.ts` still has four pre-existing stale catalog-count expectations; ESLint reports existing hook/purity errors in untouched `RideMap.tsx` and `OrderTrackingCard.tsx` logic.
- [x] 21st.dev ride-booking, fare-selector, and order-tracking references were reviewed and translated into native Expo UI patterns.

# Vonix Customer Store Pages & Orders

- [x] Reviewed 21st.dev ecommerce category, product card, order history, and receipt references; adapted category filtering, compact catalog rows/grids, history detail, and receipt actions to the native Expo design system.
- [x] Hid bundled fallback menus and known demo/placeholder rows from customer catalog screens; unavailable menus now show a retry state instead of fabricated products.
- [x] Removed fabricated default delivery ETAs; storefront, grocery, and restaurant cards only show an estimate when a positive value is supplied.
- [x] Kept real catalog categories, prices, availability, ratings, branch data, cart options, and checkout quote guards intact across restaurant, grocery, pharmacy, shop, and beauty browsing.
- [x] Past orders retain details and shareable receipt actions; added repeat-order shelves backed only by actual locally recorded checkout baskets.
- [x] Did not reconstruct carts from server history names or historical prices; the existing `BACKEND_NEEDS.md` item records the missing stable menu-item and add-on identifiers.
- [x] TypeScript passed; focused catalog, store-rating, auth-guard, and order-tracking tests passed (17/17).
- [!] ESLint still reports existing synchronous-effect state updates in the pharmacy and shop catalog screens, plus pre-existing unused-symbol/dependency warnings.

# Pass 2 follow-up — contract-safe delivery and flat auth/rating surfaces

- [x] Moped package choices now use only the API-supported `envelope`, `small_box`, and `thermal_bag` values; the selected tier shows only server-quoted fare/ETA instead of locally fabricated per-tier estimates.
- [x] Removed unsupported small-box weight claims; the required package-specific maximum weight/dimension rules and Medium/Large tier mapping are recorded in `BACKEND_NEEDS.md`.
- [x] Flattened Moped/Cargo hero and Cargo add-on sections, removed tinted icon tiles from Moped and Welcome, flattened the post-ride summary inside its sheet, and tokenized Cargo specification text for dark mode.
- [x] Preserved the existing Cargo mover range (0–2); the requested third mover remains blocked on server contract and pricing support and is recorded in `BACKEND_NEEDS.md`.
- [x] 21st.dev ride, delivery-tracking, and authentication references were reviewed previously and adapted to native Expo patterns for this pass.

# Standalone Release verification after Pass 2

- [x] Built the existing `Vonix` Release scheme with an embedded `main.jsbundle`, installed `live.vonixride.app`, and launched it on the connected iPhone 15 Pro.
- [x] Built the existing `VonixBusiness` Release scheme with an embedded `main.jsbundle`, installed `live.vonixride.business`, and launched it on the same device.
- [x] Kept native identity/signing settings unchanged; both custom DerivedData paths are gitignored.

# OPS campaigns, store priority, and partner KYC

- [x] Added localized, scheduled campaign CRUD with actor attribution, placement/service targeting, campaign metrics, frequency caps, and an additive public campaign payload that preserves existing promo-code response fields.
- [x] Added expiring, ranked merchant pins to OPS partner management and applied pin ordering to storefront, nearby, and search results without removing existing relevance or geographic constraints.
- [x] Added encrypted role-specific OPS registration data, partner phone validation, a same-origin QR flow, private document submission, audit-logged KYC detail retrieval, and queue/approval/rejection handling for drivers, merchants, and fleet partners.
- [x] Wired home, food, and market announcement surfaces to their campaign placements and service targets; replaced the third-party QR image request with backend-generated SVG.
- [x] `npx tsc --noEmit -p tsconfig.json`, backend TypeScript build, Prisma validation, and OPS dashboard JavaScript syntax check pass.
- [!] Targeted backend tests exposed existing environment/test-fixture failures (database access denied, JWT test-key configuration, and a stale nearby response assertion); campaign/role-focused tests passed.
- [x] Built both standalone Release apps with embedded `main.jsbundle`, installed `live.vonixride.app` and `live.vonixride.business` on the connected iPhone 15 Pro, confirmed both bundle IDs are installed, and successfully invoked launch for each.
- [ ] Apply migration `20261218140000_ops_promotions_and_partner_kyc` to the deployment database before enabling the new backend flow.

# Unified OPS upgrade — checklist items 1.1–1.4

- [x] Locked RIDE, EXPRESS_MOPED, and CARGO bookings to owned, 10-minute stored quotes; regressions verify the accepted fare is persisted instead of a client-submitted higher fare.
- [x] Campaign publish validates date windows with field-path errors, fills blank RU/HY/FR copy from EN, normalizes browser-local dates to ISO, and styles AI/editor inputs for readable light and dark themes.
- [x] OPS promotions now support authenticated image upload/optimization to R2, approved asset and merchant cover/logo galleries, AI-localized copy, placement preview, date scheduling, and priority-sorted active promotion responses.
- [x] Partner creation remains split into Create User / Create Partner with role-specific forms, permanent phone-scan KYC submission, verification queue handling, and four-eyes review; merchant priority score is now editable and audited alongside ranked pins.
- [x] Verification queue action explicitly confirms before marking a partner verified and activating its Vonix Business account.
- [x] `npx tsc --noEmit -p tsconfig.json`, backend `npx tsc --noEmit`, admin JavaScript syntax, diff checks, and campaign validation tests (2/2) pass.
- [!] `backend/test/partnerAuth.test.ts` has 3/4 passing cases; its remaining route-registration assertion expects `/v1/partner/auth/demo-session`, which the current partner-auth plugin does not expose. This expectation is unrelated to the OPS onboarding changes.
- [ ] Apply migration `20261218140000_ops_promotions_and_partner_kyc` to the deployment database before enabling the new backend flow.

# Unified OPS upgrade — customer ride sheets (2.2)

- [x] Reused the native spring-animated sheet on active trip tracking with three drag snaps and safe-area-aware content.
- [x] Added three-point interactive ride, Moped, and Cargo booking sheets; compact ride tariff tiles, a floating route ETA/distance pill, and expanded ride amenities/actions.
- [x] Retained existing quote selection, booking submission, payment, ride preferences, map pinpointing, and delivery offer behavior; no API or pricing contract changes.
- [x] Client and backend TypeScript checks pass; locked-fare regression suites pass (20 tests); `git diff --check` passes.

# Unified OPS upgrade — category assets and vertical isolation (2.3)

- [x] Replaced category rail glyphs with bundled studio artwork for Restaurants, Markets, Pharmacy, Shops, Beauty, and retail verticals, including explicit All selections.
- [x] Restricted Markets to grocery merchants and grocery departments; Pharmacy, Beauty, Salon, and Fashion remain isolated in their own verticals.
- [x] Added a compact first-real-product-photo thumbnail to store section tabs; sections without a product image remain text-only.
- [x] Added regression coverage for grocery department/merchant isolation; client and backend TypeScript checks and focused tests pass.

# Unified OPS upgrade — photographic promotions and live marketplace refresh (2.4)

- [x] Kept OPS photo-backed vertical promo strips visible across category/filter selections; removed synthetic fallback deals and editorial slides when no real campaign content is available.
- [x] Updated POPUP_MODAL to require campaign photography, use a photo-hero/content layout, and place the dismiss control below the card with safe-area spacing.
- [x] Standardized restaurant, market, and retail listings on full-width store cards; surfaced active OPS pin state and retained real cover/logo imagery and rating thresholds.
- [x] Added focus, foreground, and pull-to-refresh catalog refreshes using `cache: "no-store"`; guarded startup `/v1/orders` sync from guest or unauthenticated sessions.
- [x] Added cache-bypass and merchant-pin regression tests; client/backend TypeScript checks and the complete food-ordering test suite pass.

# Unified Vonix Business partner screens (3.1)

- [x] Added a Yerevan map-first driver cockpit with live earnings/demand status, a safe-area-aware draggable work panel, and a persistent online/offline action; active-trip navigation now uses a full-width draggable details sheet.
- [x] Added real order-age labels and selectable 10/15/25/40-minute prep times to the merchant queue; the chosen time is sent through the existing merchant endpoint. Existing Catalog and Request Courier routes remain available through the partner workspace.
- [x] Expanded the fleet live map and surfaced server-returned vehicle plates beside matching driver shift rows; existing earnings and revenue-split data remain server-authoritative.
- [!] Fleet payout history is not supplied by the partner fleet API; the gap is recorded in `BACKEND_NEEDS.md` and no payout rows are fabricated.
- [x] Client and backend TypeScript checks pass; the focused restaurant service test passes. The broader business-flow Jest suite is blocked by an unregistered Firebase native module in the Jest runtime.
- [x] Reviewed 21st.dev order-queue and fleet-dashboard references and adapted their hierarchy to native Vonix components.

# PASS 3 driver role — DriverBusinessDashboard spec compliance

- [x] Replaced hardcoded hex colors with design tokens across the driver cockpit: inactive mode/add-on icons and trip dropoff dot → `textSubtle`, error texts → `danger`, completed state → `success`, connection dot → `textSubtle`, route stop dropoff dot → `mapDestination`, active mode/add-on chip fills → `blueSoft`, labels/borders → `text`/`textMuted`/`border`.
- [x] Fixed dark-mode chip surfaces: `modeOption`/`addonChip` used `onPrimary` (white in both palettes) — now `surface`.
- [x] Removed the decorative blue glow (shadowColor/Offset/Opacity/Radius/elevation) from the radar core per the no-shadows-on-cards rule.
- [!] Intentionally kept: `SECTOR_BADGE_COLORS` categorical order-sector palette, `#E2E8F0` route-chip label on a fixed dark scrim, and `elevation: 12` on the floating quick-return banner (Android z-order, not a card shadow).
- [x] `npx tsc --noEmit` clean; no logic, API, or layout changes.

# PASS 3 merchant role — partner surface spec compliance

- [x] `PartnerProfileMenuButton` bottom sheet: removed decorative shadow/elevation block per the no-shadows rule (hairline top border retained for separation).
- [x] `PartnerDashboardDetail`: open-now dot → `success`/`textMuted`; ok/warn badges → `successSoft`+`success` and `dangerSoft`+`danger` tokens (were raw rgba/hex pairs that ignored dark mode).
- [x] `RestaurantDashboard` analytics chart track → `surfaceMuted` (was a manual `darkMode ?` hex pair).
- [x] `RestaurantMenuManager`: 10 placeholder colors → `textSubtle`; 5 Switch `trackColor` off-states → `disabled` token (was `#CBD5E1`/`#3A3A3A`).
- [!] Camera chrome (`#000` overlay, `#202020` controls in MenuManager/Onboarding) intentionally kept — fixed dark UI over a camera preview, theme-independent by design.
- [x] `npx tsc --noEmit` clean; no logic or API changes.

# Startup, commerce routing, and location integrity pass

- [x] Startup navigation remains gated behind the splash video first frame, bounded hydration, and video completion; client entry no longer resumes a stale local ride.
- [x] Restaurant and Market listings are canonical; legacy Food/Retail paths now redirect to the appropriate canonical verticals, and the duplicate driver dashboard route is removed.
- [x] Removed fabricated city-center location fallbacks and static landmark lookup; address search now relies on live geocoder results and returns an empty list when providers fail.
- [x] Store feeds omit distance/ETA/nearest-branch data when the customer location is unknown; saved baskets and UI now tolerate unknown ETA without fabricating a value.
- [x] Branch dispatch uses the nearest open branch rather than a customer-selected branch; surge zones are sourced only from active OPS configuration.
- [x] OPS tax and net-position estimates are hidden until finance-approved rates are configured; the missing source is recorded in `BACKEND_NEEDS.md`.
- [x] Required client/backend TypeScript checks and OPS `admin-web/app.js` syntax check pass. No Jest or test files were run.
- [!] Native Release builds and installs were not run because `DESIGN_SPEC.md` prohibits builds; native identity/configuration files were left untouched.
