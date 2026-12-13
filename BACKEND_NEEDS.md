# Vonix Backend Needs

Items discovered during the UI redesign that require backend endpoints, payload fields, or protected service updates. The OPS campaign, store-priority, and partner-onboarding items listed first are implemented in the current worktree but require migration deployment; the remaining entries are outstanding. Features without backend support remain hidden behind thin adapters and never fake data or success.

No API keys, secrets, credentials, database URLs, or environment values belong in this document.

## Implemented in the OPS campaigns and onboarding flow

- **Campaign administration and public delivery**: OPS can create, edit, pause, and delete scheduled, localized `Announcement` campaigns through `/v1/admin/promotions`. `/v1/app/announcements` and the additive `campaigns` field on `/v1/promotions/active` return campaigns filtered by placement, service, schedule, segment, and server-side frequency caps. Existing promo-code fields on `/v1/promotions/active` are preserved.
- **Store pinning**: Merchant profiles have OPS-managed pin state, rank, optional expiry, and actor attribution. The restaurant/storefront, nearby-merchant, and merchant-search listings rank active pins before sponsored/organic results while retaining their existing service, verification, distance, and relevance filters.
- **Staff-assisted partner KYC**: OPS account creation requires partner phone numbers and captures role-specific registration fields encrypted at rest. New partner profiles remain unverified and non-dispatchable until a private phone-scanned KYC submission enters the verification queue. Fleet partners follow the same pending-review and approval/rejection lifecycle.
- **Sensitive registration review**: KYC staff can retrieve decrypted registration/OCR details only through the authenticated verification endpoint; each view is audit logged. Private scanned documents remain in the KYC vault, and QR generation is same-origin/local rather than sending bearer scan URLs to a third-party service.
- **Deployment requirement**: Apply `backend/prisma/migrations/20261218140000_ops_promotions_and_partner_kyc` before deploying the new backend routes.

## Authentication & Account

- **Apple Sign-In endpoint**: `POST /auth/apple` accepting `{ identityToken: string, authorizationCode?: string, fullName?: { givenName?: string, familyName?: string }, appSource: "vonix" | "business" }` and returning `{ accessToken: string, refreshToken?: string, account: AccountSummary }`.
- **Google Sign-In endpoint**: `POST /auth/google` accepting `{ idToken: string, appSource: "vonix" | "business" }` and returning `{ accessToken: string, refreshToken?: string, account: AccountSummary }`.
- **Email/password & email verification endpoints**:
  - `POST /auth/email/register` (`{ name: string, email: string, password: string, acceptedTerms: boolean }`)
  - `POST /auth/email/login` (`{ email: string, password: string }`)
  - `POST /auth/email/forgot-password` (`{ email: string }`)
  - `POST /auth/email/verify` (`{ email: string, code: string }`)
- **Linked sign-in methods & security**: `GET /account/security` returning `{ methods: { provider: "phone" | "email" | "apple" | "google", verified: boolean, maskedIdentifier?: string }[] }`, `POST /account/password` for password change, `GET /account/sessions` & `DELETE /account/sessions` for active devices / log out of all devices, and `DELETE /account` returning `{ deleted: boolean }` for server-confirmed account deletion.
- **Promo code redemption**: `POST /loyalty/promo-codes/redeem` (`{ code: string }`) returning `{ applied: boolean, discountAmd?: number, message?: string }`.
- **Stable public account ID & rating**: Ensure `AccountSummary` includes `{ publicId: string, rating?: number, ratingCount?: number }` so Profile header displays a real copyable Vonix ID and passenger rating.
- **Trusted contacts sync & trip-share preferences**: `GET /account/trusted-contacts`, `POST /account/trusted-contacts` (`{ name: string, phoneNumber: string, isEmergency?: boolean }`), `DELETE /account/trusted-contacts/:id`, and `PATCH /account/safety-settings` (`{ autoShareTrips: boolean }`). Currently local-only unless backed by server endpoints.
- **Favorites & invite/referral**: `GET /account/favorites`, `POST /account/favorites`, `DELETE /account/favorites/:id`, and `GET /account/referral` (`{ code: string, shareUrl: string, rewardAmountAmd?: number }`).

## Payments & Idempotency

- **Payment method linking & tokenized cards**: `GET /payments/methods`, `POST /payments/methods/intent`, `DELETE /payments/methods/:id`, `PATCH /payments/methods/:id/default` returning `{ id: string, brand: string, last4: string, expMonth: number, expYear: number, isDefault: boolean }`.
- **Idempotency keys**: Support `Idempotency-Key` header on:
  - `POST /orders` (food / shop / pharmacy / beauty checkout)
  - `POST /rides` / booking confirmation & cancellation
  - `POST /payments/*` & courier/driver tipping
  - Partner offer accept/decline and rating submission
- **Atomic dispatch & order claims**: Server-side transactional/conditional lock guarantees so ride/order offers can only be claimed once.

## Mobility (Ride, Moped, Cargo)

- **Base-fare / tariff endpoint**: No public endpoint returns a per-service base fare (e.g. `GET /tariffs` or `GET /services/:id/tariff` returning `{ baseFareAmd: number, currency: "AMD" }`). The client cannot show a "from <base fare>" price before a destination is entered, so the pre-destination price row stays hidden. Add a base-fare endpoint so the client can display `from {baseFareAmd}` AMD without computing fares client-side.
- **Real per-vehicle-class pickup ETA**: Booking/vehicle-availability response should include `etaMinutes: number | null` per vehicle class (`start`, `comfort`, `comfort_plus`, `multi_place`, `electro`, `business`, `moped`, `cargo_*`) rather than a single shared or omitted value.
- **Ride options pricing & support**: Explicit server support/pricing fields for `childSeat`, `pet`, `luggage`, `passengerCount`, `splitFare`, `scheduledPickupAt`, and `surgeMultiplier` + `surgeReason`.
- **Raise fare / priority boost during search**: `POST /rides/:id/raise-fare` (`{ deltaAmd: number }`) if passenger price adjustment is supported.
- **In-trip stop changes**: `PATCH /rides/:id/stops` (`{ stops: CoordinatePlace[] }`) for adding or modifying stops during an active trip.
- **Moped package limits and tiers**: Define and enforce max weight/dimensions per supported package type (`envelope`, `small_box`, `thermal_bag`), plus quote mappings for requested Medium/Large tiers before those options are exposed in the client.
- **Cargo proof-of-delivery & helpers**: Support `helpersCount`, `floor`, `hasElevator`, `cargoPhotos[]`, pickup/dropoff contact phone fields, and `proofOfDelivery` (`{ photoUrl?: string, signedAt?: string, note?: string }`).
- **Cargo mover capacity**: The current client/server contract limits movers to 0–2; add the third mover option and corresponding quote/pricing support before the UI offers 0–3.

## Food, Shop, Pharmacy, Beauty

- **Item substitution preference**: Per-cart-item `substitutionPreference: "replace_similar" | "remove" | "contact_me"` in `POST /orders`.
- **Delivery vs. Pickup mode & store hours**: `supportsPickup: boolean`, `openingHours` structured schedule, and `freeDeliveryThresholdAmd?: number` on store detail.
- **Courier tipping & post-delivery tip**: `tipAmd?: number` on order checkout and `POST /orders/:id/tip` post-delivery.
- **Pharmacy prescription upload**: `requiresPrescription: boolean`, `ageRestricted?: boolean`, and `POST /orders/prescriptions` returning `{ prescriptionId: string, status: "uploaded" | "verified" | "rejected" }`.
- **Beauty service booking**: Dedicated slot availability `GET /merchants/:id/slots` and booking endpoint if time-slot service appointments (not just product delivery) are offered.
- **Structured fees & minimum order**: Explicit `serviceFeeAmd`, `smallOrderFeeAmd`, `minimumOrderAmd`, and real `upsellItems[]` per store.

## Partner onboarding

- **Verified office appointment details**: Partner onboarding and verification responses do not currently provide a confirmed office address, map point, phone number, or working hours. The apps omit map links and direct partners to support until the backend returns verified contact/location data.

## Localization & Protected Services (`services/language.tsx`)

- **Plural rules in `services/language.tsx`**: `services/language.tsx` (protected) currently ships `en | ru | hy | fr` flat key lookup without ICU plural rules. Add pluralized keys (e.g. `1 item` vs `2 items`) in `services/language.tsx`. UI code handles plurals via `formatCountLabel` for the existing supported languages in the meantime.

## UI Features Hidden Pending Backend Fields

- **Order-history cart restoration**: A safe reorder needs stable `menuItemId`, `quantity`, and selected add-on IDs for each historical line, plus current item availability. History's normalized client entry only has order-level merchant/location/status/total fields; don't recreate a cart from names or historical prices.
- **Tip UI**: Not implemented. Backend has no `tipAmd` field on checkout payload and no `POST /orders/:id/tip` endpoint. Tip rows/chips are omitted from CheckoutScreen.
- **Self pick-up UI**: Not implemented. Backend has no `supportsPickup` field on store detail and no pickup-mode checkout flow. Only delivery mode is shown; pickup toggle is omitted.
- **Cursor pagination**: Activity/order history uses client-side slicing (20 items/page) because the API only supports `limit`, not cursor-based pagination. Backend should support `cursor`/`nextCursor` for efficient history scrolling.
- **Finance-approved tax configuration**: The OPS P&L has no approved jurisdiction/rate source. Geo-tax and net-position estimates are therefore hidden and returned as unavailable; add a finance-owned, audited tax configuration before enabling them.

## Fleet Owner Portal

- **Partner authentication for Fleet Owner**: The Fleet portal APIs already require `FLEET_PARTNER_ADMIN` and a server-bound `fleetPartnerId`, but `/v1/partner/auth` login/registration role schemas and role mapping do not accept a fleet role. Add the supported fleet login role and resolve the Fleet Partner application/status on the server before exposing fleet sign-in in the app. Until then, the client can only route a server-provisioned fleet session; it must not fabricate or bypass authorization.
- **Fleet shift assignment**: Fleet-owner APIs expose each vehicle's active-shift count, but assigning a vehicle to a driver shift is only available through the driver-facing shift-start flow. Add a fleet-scoped assignment endpoint if owners are expected to assign shifts; the portal currently displays live shift state without offering assignment controls.
- **Current revenue split for all assigned drivers**: `/v1/partner/fleet/earnings` includes driver split values only for drivers with completed trips in the requested period. Expose the current `driverSharePercent` for every active fleet assignment so the portal can edit splits even when a driver has no completed trip in the period.
- **Fleet payout history**: The partner fleet API returns a bounded earnings summary but no payout records. Add a fleet-scoped payout-history endpoint with amount, status, and settlement timestamps before displaying payout rows in the Fleet Owner portal; do not infer settlements from earnings.
