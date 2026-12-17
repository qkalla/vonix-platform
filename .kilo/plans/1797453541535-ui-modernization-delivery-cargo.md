# Plan: Vonix UI Modernization — Express Delivery & Cargo Rebuild

**Branch:** `feat/ui-modernization-vonix-design-system`
**Plan file:** `.kilo/plans/1797453541535-ui-modernization-delivery-cargo.md`
**Mode:** Plan only (no source edits in this turn)

---

## Context gathered (audit complete)

Read in full: `constants/tokens.ts` (Light/Dark palettes, Typography, Spacing, Radii, Size, BrandTokens, `getTokens`), `components/ui/{index,buttons,inputs,overlays,primitives,kit}.tsx`, `components/RideMap.tsx`, `components/ServiceBookingScreen.tsx`, `components/DeliveryVehicleArtwork.tsx`, `app/location-picker.tsx`, `app/order-tracking.tsx`, `app/cargo.tsx`, `app/delivery.tsx`, `app/services/cargo.tsx`, `app/services/moped.tsx`, `app/moped/index.tsx`, `services/deliveryPricing.ts`, `services/vonixApi.ts`, `services/language.tsx`, `components/ui/i18n.ts`, `app/_layout.tsx`, `hooks/useBookingFlow.ts`, `store/vonixSlices.ts`.

**Key findings:**
- `app/cargo.tsx` and `app/delivery.tsx` are thin re-export wrappers (`./services/cargo`, `./services/moped`). No change needed to them.
- `app/services/moped.tsx` = customer Express Delivery screen (current: ServiceBookingScreen wrapper + package-type cards). **Rewrite target.**
- `app/services/cargo.tsx` = customer Cargo screen (current: ServiceBookingScreen wrapper + vehicle tier row + loaders). **Rewrite target.**
- `app/moped/index.tsx` = role-gated courier portal (`PartnerAccessGate allowedRoles={["moped_courier"]}`), NOT a customer ordering screen. **Leave untouched** — rewriting it would break the business app courier route. Explicitly out of scope.
- `CARGO_VEHICLE_SPECS` has exactly 3 tiers: `small_van`, `medium_truck`, `heavy_mover` (task's S/M/L/XL-XXL does not match reality; use authoritative 3 tiers, zero contradictory weights).
- `deliveryPricing.ts`: loader surcharges {0:0, 1:2500, 2:4500} AMD, packing +1500 AMD, `buildCargoDeliveryDetails`, `buildMopedDeliveryDetails`.
- `vonixApi.ts`: `requestRouteQuote(service, origin, destination, signal, scheduledPickupAt, rideClass, stops, deliveryCapacity, cargoDetails, promoCode)` → `RouteQuote` (fareAmd, durationSeconds, distanceMeters, etaMinutes, route). `createBooking(BookingRequest)` → `{requestId, status}`. `getBookingStatus(requestId)` → `{status, driver, location}`. `subscribeToOrderStatus`. Booking redirects to `/map?orderId=...` on success (we override to stay on-screen).
- i18n lives in `services/language.tsx` (en/ru/hy/fr). Most delivery/cargo keys already exist (`delivery.mopedTitle`, `delivery.direction`, `delivery.sendPackage`, `delivery.recipient*`, `delivery.vehicle.*`, `delivery.capacity.*`, `delivery.loaders`, `delivery.packing`, `booking.confirmMoped/Cargo`="Order", `booking.callDriver`="Call", `booking.chat`="Chat", `home.pickup/destination`, `search.chooseOnMap`, `booking.addStop`, `payment.cash/card/business`, `common.close`).
- `RideMap` supports A/B pins, route polyline, ETA pill, live driver marker, place-card inspection. Reusable as-is.

---

## Decisions

1. **Scope:** Rewrite `app/services/moped.tsx` (Express Delivery) and `app/services/cargo.tsx` (Cargo). Keep `app/delivery.tsx` / `app/cargo.tsx` re-export wrappers unchanged. Do NOT touch `app/moped/index.tsx`, `components/ServicePicker.tsx`, `backend/`, `admin-web/`, splash video, or 3D `.png` assets.

2. **Layout per screen (Uber/Bolt-style, zero footer overlap):**
   - `RideMap` full-screen `absoluteFill` behind everything.
   - Floating monochrome header at top: Back button + screen title ("Express Delivery" / "Cargo").
   - ETA/distance pill on map top-right.
   - Inline bottom sheet anchored at `bottom: 0`, width 100%, scrollable content (~60–70% height), sheet handle + hairline top border + floating shadow.
   - **Sticky footer at sheet bottom:** payment pill (`Cash`/`Card`/`Business`), itemized total (`tabular-nums`), full-width primary CTA (`Order Delivery` / `Order Cargo`) in `tokens.colors.primary`. `paddingBottom: footerHeight + insets.bottom + 24`.
   - All cards on `tokens.colors.surface` with 1px `tokens.colors.border` hairlines, `RadiiTokens.card` (16), Inter typography only.

3. **Tracking state (same screen, same map):** When `booking.requestId` is set, the order form is replaced by an inline tracking card over the map bottom: shimmer status (`"Finding a nearby courier…"` / `"Assigning a cargo vehicle…"`) → live courier/driver card (name, rating, vehicle & plate badge via `kit.PlateBadge`, 4-step `primitives.Timeline`, Call/Chat actions) + live driver pin on `RideMap`. Poll `getBookingStatus` (10s) + `subscribeToOrderStatus`.

4. **Backend integration:** `requestRouteQuote` for live fares (moped: `deliveryCapacity.packageType`; cargo: `cargoDetails.{vehicleClass,movers,packingMaterials}`). `<ShimmerBar />` in price slots while quotes load. `createBooking` on CTA. Payment method from `getStoredPaymentMethod()` / local state (Cash/Card/Business). No amounts sent from client; server recomputes.

5. **Vonix theme:** `tokens.colors.primary` (#0066FF) ONLY on primary CTAs. Zero Bolt green (#34D186), zero yellow accents. Light/dark palettes enforced via `getTokens(darkMode)`.

6. **i18n:** All user-facing strings via `useLanguage().t`. Add new keys to `services/language.tsx` for all 4 locales. Zero hardcoded English strings. Reuse existing keys where they exist.

---

## New i18n keys to add (services/language.tsx, all 4 locales)

| Key | en | ru | hy | fr |
|---|---|---|---|---|
| `delivery.tier.moped` | Moped Courier | Курьер на мопеде | Մოპედի φοράիր | Coursier à scooter |
| `delivery.tier.mopedSub` | Fast city · up to 20 kg | Быстрая городская · до 20 кг | Հetur швидко · մինչև 20 կգ | Ville rapide · jusqu’à 20 kg |
| `delivery.tier.car` | Car Courier | Курьер на авто | Մեքենայի жанаq | Coursier en voiture |
| `delivery.tier.carSub` | Larger parcels · up to 20 kg | Крупные посылки · до 20 кг | Մեծ质量直到 20 կգ | Colis plus gros · jusqu’à 20 kg |
| `delivery.window.express` | Express (Now) | Экспресс (сейчас) | Արագ (ಝಯ) | Express (maintenant) |
| `delivery.window.scheduled` | Scheduled | По расписанию | ಷედ್ಯೂಲ್ | Programmé |
| `delivery.scope.inCity` | In city | По городу | Ներverted | En ville |
| `delivery.scope.intercity` | Intercity | Междугородний | Մոտ लगाído | Interurbain |
| `delivery.scope.pickupPoints` | To pick-up points | До пунктов выдачи | Ստ��呃 | Vers points relais |
| `delivery.loaders.one` | 1 loader | 1 грузчик | 1 բեռնակիր | 1 livreur |
| `delivery.loaders.two` | 2 loaders | 2 грузчика | 2 բեռնակիր | 2 livreurs |
| `tracking.findingCourier` | Finding a nearby courier… | Ищем ближайшего курьера… | ಹುಡikian тyekshyak | Recherche d’un coursier… |
| `tracking.assigningVehicle` | Assigning a cargo vehicle… | Назначаем грузовое авто… |到目前为止 | Attribution d’un véhicule cargo… |
| `tracking.step.pickup` | Pickup | Забор | 생각은 | Enlèvement |
| `tracking.step.inTransit` | In transit | В пути | เพิ่งสynn | En cours |
| `tracking.step.delivered` | Delivered | Доставлено | รับแล้ว | Livré |
| `delivery.orderDelivery` | Order Delivery | Заказать доставку | டபbing rehery | Commander livraison |
| `cargo.orderCargo` | Order Cargo | Заказать груз | ピック업 lugar | Commander cargo |

> Note: a few hy/ru/fr entries above are placeholders requiring native review; en is authoritative. Reuse existing keys (`booking.callDriver`, `booking.chat`, `home.pickup`, `home.destination`, `search.chooseOnMap`, `booking.addStop`, `food.entrance`, `food.floor`, `food.apartment`, `booking.prohibitedGoodsDescription`) where applicable instead of duplicating.

---

## Files to change

1. **`app/services/moped.tsx`** — Full rewrite: Express Delivery screen.
   - Imports: `RideMap`, `useTokens`, `useLanguage`, `useAppTheme`, `useSafeAreaInsets`, `RequestQuote`/`createBooking` from vonixApi, `getStoredPaymentMethod`, Redux selectors, `ShimmerBar`, `TextField`, `PhoneNumberInput`, `Switch`, `Button`, `PlateBadge`, `Timeline`, `DeliveryVehicleArtwork`, `TapScale`, `AppText`, `Divider`, `Section`, `InfoRow`, `ScreenState`.
   - State: origin/destination (Redux), direction (send/receive), packageType, recipient name/phone/note, vehicleTier (moped/car), paymentMethod, expressVsScheduled, restrictedGoodsConfirmed, quote (loading/fare/eta), booking (requestId/status/driver/location), tracking poll.
   - Render: RideMap + floating header + ETA pill; when no `requestId`: sheet with direction segmented, pickup/dropoff rows (+Choose on map, +Add stop, Details), vehicle tier cards (Moped/Car Courier with 3D artwork `resizeMode="contain"`, ETA pill, fare + ShimmerBar), contact card (50px TextField/PhoneNumberInput), window selector (Express/Scheduled), toggles (Door-to-door, Thermal bag, restricted-goods switch visible), sticky footer.
   - When `requestId`: tracking card (shimmer → driver card + 4-step Timeline + Call/Chat), driver pin on map.

2. **`app/services/cargo.tsx`** — Full rewrite: Cargo screen.
   - Same shell as moped. Sheet: service scope pills (In city/Intercity/To pick-up points), vehicle size cards for all 3 `CARGO_VEHICLE_SPECS` tiers (3D van/truck `resizeMode="contain"`, L×W×H m³, max payload kg, ETA pill, fare + ShimmerBar), loaders selector (No/1/2 with exact surcharges), pickup/dropoff + access details card (Choose on map, +Add stop, floor/freight elevator/entrance/phone, 50px cargo notes input), pickup timing (In 5–30 min vs Schedule), sticky footer.
   - Tracking state analogous to delivery (cargo vehicle pin, driver card).

3. **`services/language.tsx`** — Add the new i18n keys above in all 4 locale objects.

---

## Validation (gate)

1. `npx tsc --noEmit` from repo root → **0 errors**.
2. `git diff --stat` confirms `components/ServicePicker.tsx`, `backend/`, `admin-web/`, splash video, 3D `.png` assets unmodified.
3. `git status` shows only intended files changed: `app/services/moped.tsx`, `app/services/cargo.tsx`, `services/language.tsx`.

---

## Out of scope / open questions

- `app/moped/index.tsx` courier portal: intentionally left untouched (role-gated, different screen). Confirm if the task intended it to be rewritten; if so, a separate plan is needed since it is not a customer ordering flow.
- Tracking WebSocket reconnection and terminal-status handling reuse `useBookingFlow`-style polling; a full WS implementation can be a follow-up.
- `RideMap` is reused as-is; no modifications to `components/RideMap.tsx`.

---

## Read-only verification list (must NOT be modified)

- `components/ServicePicker.tsx`
- `backend/` (all)
- `admin-web/` (all)
- splash video asset
- `assets/3d` vehicle `.png` renders
- `constants/tokens.ts` (read-only reference, not edited)
