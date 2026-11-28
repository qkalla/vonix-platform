# Vonix Overhaul Tracker

## Phase 0 — Inspection
- [x] Inspect git status, recent commits, and target files
- [x] Locate `"Demo item"`, raw `retail.*` keys, `"Yerevan · Yerevan"`, and broken image URLs

## Phase 1 — 15 Shop Verticals + All Sub-Categories with Dedicated 3D Models
- [x] Wire full 3D Category Matrix (`constants/categoryIcons.ts` & `FoodCategoryArtwork.tsx`)
- [x] Zero duplicates (`Khachapuri` has distinct Adjarian Khachapuri model `khachapuri.png`)
- [x] Replace flat emojis (`💊`) and repeated blue bags with 3D models
- [x] Launch-ready test catalogs in `backend/scripts/seed-demo-stores.ts` across 15 shop categories + grocery + food
- [x] Replace all `${product.name} · ${store.businessName}` with real shopper descriptions
- [x] Fix `Vonix Beauty Studio` category → `BEAUTY` (not `GROCERY`)
- [x] Fix image URLs (`Compact Umbrella`, `Antiseptic Wipes`, `Vitamin C`, `Double Cheeseburger`)

## Phase 2 — Main Home Screen & Account Return Button
- [x] Keep bottom tab bar hidden on Home (`(tabs)/_layout.tsx`)
- [x] 44x44 top-right `Orders` + `Profile` buttons
- [x] Borderless Bento grid (Rides + Food & Meals, Markets + Pharmacy + Express, Shops + Freight & Cargo)
- [x] Keep Freight & Cargo prominently on Main Home screen
- [x] Living bottom feed (Active Order Live Banner, Promo banner, Featured cards)
- [x] Personal / Account Page: Clean `← Return to Home` button at top-left (no redesign)

## Phase 3 — Bespoke Vertical Storefronts + Order History in Food, Grocery & Shops
- [x] Remove floating Receipt FAB from `food.tsx`, `retail.tsx`, `CartScreen.tsx`, and `CheckoutScreen.tsx`
- [x] Clean Orders & History header button opening Orders / reorder
- [x] `food.tsx` (Restaurants): Editorial discovery hero, smart filter chips (`Under 25 min`, `Free delivery`, `Top rated`, `Open now`), `"Order again"` strip, rich store cards, inside-store rounded cover header, compact `+ / -` steppers
- [x] Markets / Grocery: 2-column product grid with unit/weight badge, inline `+ / -` stepper, out-of-stock swap preference
- [x] Pharmacy: clinical mint/teal accents, symptom quick-tiles, active ingredient + dosage, discreet bag toggle
- [x] Beauty & 15 Shop Verticals: 3D sub-category strip, balanced category pills, 2-column boutique cards, compact `+ / -` steppers

## Phase 4 — Cart, Checkout & Orders Polish
- [x] `CartScreen.tsx`: Valid fallback artwork on missing/errored image (`Double Cheeseburger`), fix right-edge clipping
- [x] `CheckoutScreen.tsx`: Auto-calculate itemized AMD breakdown via `services/orderTotals`
- [x] `CheckoutScreen.tsx`: Remove `"Confirm this delivery pin"` radio checkbox
- [x] `CheckoutScreen.tsx`: Delivery handoff chips (`Leave at door`, `Meet outside`, `Call on arrival`), entrance/apartment/door-code inputs via `buildSpecialInstructions()`
- [ ] `CheckoutScreen.tsx`: Tip courier chips — NOT implemented (backend has no `tipAmd` field)
- [ ] `CheckoutScreen.tsx`: Card/Idram "Coming soon" badge — NOT implemented (card row hidden)
- [x] `app/search.tsx`: Unified search across places, restaurants, and shop categories with recent chips & trending

## Phase 5 — Ride Screen: Online/Offline Parity & Yandex-Grade Map + Pins
- [x] Offline Ride layout parity in `RideOptionsSheet.tsx` (zero extra boxes between pickup/dropoff and vehicle cards, slim 1-line top offline pill, cached estimates)
- [x] Move `"5 min away"` pill off car roof and fix `"Vonix Comf..."` truncation
- [x] `RideMap.tsx`: Adjust `edgePadding` so Pickup pin is never under top card
- [x] Sleek Departure `A` & Destination `B` pins
- [x] Yandex-style Place & Grade card on pin tap/drag (`4.8 ★`, quick buttons `Set Pickup`, `Set Destination`, `Add entrance note`)

## Phase 6 — Dynamic Service- & Vehicle-Aware Order Progress Bar + Live Activity
- [x] Wire `resolveOrderProgressVisual(serviceType, status, vehicleType)` into `OrderTrackingCard.tsx`
- [x] Wire into Home active-order banner, `Your orders`, and Live Activity

## Phase 7 — Verification Gate
- [x] `npx tsc --noEmit` → 0 errors
- [x] `npx jest --no-cache` → 231 tests pass (42 suites)
- [x] `npx eslint` → 0 errors, 0 warnings on changed files
- [x] `git diff --stat` showing all file groups modified
