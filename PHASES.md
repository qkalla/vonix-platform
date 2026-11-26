# Vonix Mobile Apps Overhaul — PHASES.md

## Phase 1: Design Token Migration (Complete ✅)
- [x] Core tokens & primitives (`constants/tokens.ts`, `components/ui/useTokens.ts`, `components/ui/overlays.tsx`)
- [x] Home screen & dynamic bottom-sheet drag motion (`app/(tabs)/index.tsx`)
- [x] Food, Restaurants, Grocery/Markets/Shops, Pharmacy screens (`app/services/food.tsx`, `retail.tsx`, `meals-hub.tsx`)
- [x] Cart, Checkout, Live Order Tracking, Orders tab/subpages (`components/CartScreen.tsx`, `CheckoutScreen.tsx`, `app/order-tracking.tsx`, `app/(tabs)/activity.tsx`)
- [x] Ride, Moped, Cargo, Express (`app/services/moped.tsx`, `rides.tsx`, `cargo.tsx`, `components/ServiceBookingScreen.tsx`)
- [x] Customer auth screens (`app/welcome.tsx`, `app/whatsapp-otp.tsx`, `app/auth/email.tsx`, `app/location-picker.tsx`, `app/reserve.tsx`, `app/map.tsx`)
- [x] Partner auth core (`components/PartnerOnboarding.tsx`, `PartnerAccessGate.tsx`, `PartnerProfileMenuButton.tsx`, `DriverStaleBadge.tsx`)
- [x] Shared/components: `TripRatingSheet.tsx`, `NavigationVoiceSettings.tsx`, `ServiceLoadingState.tsx`, `AnimatedSplash.tsx`, `RestaurantDashboard.tsx`, `PartnerVerificationBlock.tsx`, `BusinessDemoBanner.tsx`, `HeaderLogo.tsx`, `MetallicFrame.tsx`, `VonixLogo.tsx`
- [x] Delegated batch: `MobilityArtwork.tsx`, `PinpointPanel.tsx`, `NavigateCard.tsx`, `VehicleOptionCard.tsx`, `ActiveFoodOrdersDrawer.tsx`, `ServicePicker.tsx`, `FoodDiscovery.tsx`, `RestaurantKitchenTerminal.tsx`, `RideOptionsSheet.tsx`, `PostRideSupportCard.tsx`, `DriverStatusCard.tsx`, `AIAssistantSheet.tsx`, `RestaurantBusinessOnboarding.tsx`, `InteractiveSheet.tsx`, `NativeDatePickerField.tsx`, `PartnerOfflineSandbox.tsx`, `IdentityVerification.tsx`, `MapVehicleMarker.tsx`, `PartnerDashboardDetail.tsx`, `CampaignBanner.tsx`, `OrderRatingScreen.tsx`, `NavigationArrowMarker.tsx`, `FoodCategoryArtwork.tsx`, `PartnerDashboardLinks.tsx`, `RestaurantMenuManager.tsx`, `RideMap.tsx`, `OrderTrackingCard.tsx`, `DeliveryVehicleArtwork.tsx`, `ActiveOrdersStack.tsx`, `SearchBar.tsx`, `RouteStopsSheet.tsx`, `VonixRoute.tsx`, `CenterPin.tsx`, `Smooth3DVehicleMarker.tsx`
- [x] App screens: `app/search.tsx`, `app/admin-dispatch.tsx`, `app/driver/profile.tsx`, `app/admin-verification.tsx`, `app/auth/email.tsx`, `app/driver/index.tsx`, `app/(tabs)/services.tsx`, `app/+not-found.tsx`, `app/dashboard/index.tsx`, `app/whatsapp-otp.tsx`, `app/moped/index.tsx`
- [x] Verify all `Theme.` references eliminated (except `useAppTheme` for darkMode boolean, and protected `services/` directory infrastructure)

## Phase 2: 3D Category Models & Vertical Storefronts
- [ ] Replace duplicated food icons with dedicated 3D isometric models (`.webp`)
- [ ] Restaurants: Pizza, Adjarian Khachapuri, Burger, Shawarma, Khorovats, Sushi, Salad, Coffee, Desserts
- [ ] Supermarkets: Produce, Dairy, Bakery, Beverages, Snacks, Meat/Deli, Household, Baby/Pet
- [ ] Pharmacy: Medicine, First-Aid, Thermometer, Skincare, Mother/Baby, Vitamins
- [ ] Shops/Retail/Flowers: Bouquet, Gift box, Electronics, Beauty
- [ ] Smart storefront differentiation per vertical (intent filters, aisle nav, symptom tiles, etc.)

## Phase 3: Yandex-Grade Map & Pin System
- [ ] Clean high-detail vector map with street labels, building numbers, POI icons
- [ ] Redesigned pickup pin (A) - circular blue with GPS halo + ETA pill
- [ ] Redesigned destination pin (B) - dark/accented with target/flag icon
- [ ] Live route polyline with traffic tint, ETA badge, bearing-interpolated vehicle icons
- [ ] Tap/drag pin → Yandex-style Place & Grade callout (address, venue, rating, actions)

## Phase 4: Offline Ride Resilience
- [ ] Compact non-blocking offline strip (top banner)
- [ ] Cached vehicle classes with base estimates (tabular-nums)
- [ ] Smart offline action bar (auto-retry on reconnect)
- [ ] Offline vector tile & geocoding cache

## Phase 5: Checkout & Order Pages Overhaul
- [ ] Zero overlapping FABs (respect SafeArea + sticky footer)
- [ ] Auto-calculated live quote breakdown (subtotal, delivery, service, promo, total)
- [ ] Interactive delivery address mini-map with entrance/floor/intercom/note
- [ ] Clean payment selector (Cash, Card, Idram, Apple/Google Pay)
- [ ] Courier tip chips + full-width primary CTA

## Phase 6: Dynamic Service/Vehicle-Aware Progress Bar + Live Activity
- [ ] State-machine progress bar across In-App, Home Banner, iOS Live Activity, Android Notification
- [ ] Food: Restaurant → Kitchen → Moped/Car → Doorstep
- [ ] Market/Pharmacy/Shop: Basket → Package → Moped/Car
- [ ] Rides: Pulsing Pin → Car moving along track
- [ ] Courier: Parcel → Moped moving along track
- [ ] Cargo: Crate → Van/Truck moving along track

## Phase 7: Verification & Build
- [ ] TypeScript typecheck (`npx tsc --noEmit`)
- [ ] ESLint (`npm run lint`)
- [ ] Jest tests (`npm test`)
- [ ] Expo prebuild verification (no native identity changes)
- [ ] Dev client smoke test