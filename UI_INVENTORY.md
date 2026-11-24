# Vonix UI Redesign Inventory

Full inventory of every screen, subpage, sheet, dialog, and shared component across all roles.
An item is ticked `[x]` ONLY after it has been redesigned to match the Phase specification, wired to real services, verified in light & dark mode with loading/empty/error states, and passes its phase acceptance checks.

**Stack Summary**
- **Framework**: Expo SDK ~57, React Native 0.86, Expo Router, TypeScript (strict), Redux Toolkit, MapLibre (`@maplibre/maplibre-react-native`).
- **App Variants**: `VONIX_APP_VARIANT=vonix` (Customer `com.vonix.app`) and `VONIX_APP_VARIANT=business` (Vonix Business `com.vonix.business`).
- **Icons**: `Ionicons` (`@expo/vector-icons`).
- **Typography**: `Inter` (`400Regular`, `500Medium`, `600SemiBold`, `700Bold`).
- **Theme / i18n**: `services/theme.tsx` (light/dark/system), `services/language.tsx` (protected: `en | ru | hy | fr`), `services/connectivity.tsx` (protected).

---

## Phase 0 — Design System & Shared Components (`constants/tokens.ts`, `components/ui/`)

### Tokens & Helpers
- [x] `constants/tokens.ts` — Light & Dark palettes, typography scale, 4/8 spacing, radii, floating-only shadow, scrim `rgba(0,0,0,0.4)`, `getTokens()`
- [x] `constants/Theme.ts`, `constants/designSystem.ts`, `constants/Colors.ts` — bridged to `constants/tokens.ts`
- [x] `components/ui/useTokens.ts` — live theme-aware `useTokens()` hook
- [x] `components/ui/format.ts` — AMD currency formatter (`"1 100 ֏"`), pluralization helper, tabular formatting
- [x] `components/ui/navigation.ts` — `useSafeBack`, Android `BackHandler` helper, `useLockedNavigation`
- [x] `components/useLockedPress.ts` — synchronous + cooldown single-action press lock

### Shared Components (`components/ui/`)
- [x] `AppText` (Inter weights, sentence-case, `tabular`, scale variants)
- [x] `PrimaryButton`, `SecondaryButton`, `TextButton`, `DangerButton`
- [x] `IconButton` (and `RoundIconButton` alias)
- [x] `TextField` (with password toggle, inline error/hint, RTL)
- [x] `SearchBar`
- [x] `OTPInput` (separate boxes, auto-focus, paste/autofill, `onComplete`)
- [x] `Select` (uses shared `BottomSheet`, no separate Modal)
- [x] `Chip`
- [x] `ListRow` (56px, leading icon without tinted square, value/badge, chevron, divider)
- [x] `SectionHeader`
- [x] `TopBar` (44px back button, title, right actions, 1px divider, RTL-aware)
- [x] `TabBar` (horizontal underline tabs)
- [x] `BottomNav` (Home, Orders, Account, no glow)
- [x] `BottomSheet` (24px top radius, drag handle, swipe-to-dismiss, max 90%, keyboard & safe-area aware, 40% black scrim)
- [x] `Dialog` (centered, radius 20, two-button layout, 40% black scrim)
- [x] `Toast` (plus Toast host/controller & "Back online" support)
- [x] `Switch` (aligned baseline row, no card)
- [x] `Checkbox`
- [x] `Radio`
- [x] `Stepper` (and `QuantityStepper` alias)
- [x] `Badge` & `StatusPill` (and `StatusBadge` alias)
- [x] `Avatar` (fully round, no gradient)
- [x] `RatingStars` (display & interactive)
- [x] `Divider` (1px hairline divider)
- [x] `Skeleton` (and `SkeletonLoader` alias)
- [x] `EmptyState` & `ErrorState`
- [x] `ProgressBar` & `Timeline`
- [x] `StickyCartBar`
- [x] `PriceRow`
- [x] `components/ScreenHeader.tsx`, `components/ModalAtmosphere.tsx`, `components/navigation/TabBarIcon.tsx` — updated/aligned with Phase 0 tokens & rules
- [ ] `components/InteractiveSheet.tsx` — scheduled for full sheet/map unification in Phase 5

---

## Phase 1 — Account & Personal Area (Customer)

- [x] `app/(tabs)/account.tsx` — logged-out compact header + grouped rows; logged-in profile header, quick actions, grouped rows with dividers, log out, delete account dialog (no Slide to main menu, no Passenger profile card, no sync banner)
- [x] `app/(tabs)/profile.tsx` — profile route alignment (`export { default } from "./account"`)
- [x] `app/account/_layout.tsx` — swipe-back Stack layout for all account subpages
- [x] `app/account/profile.tsx` — full-screen profile edit form (avatar edit, sentence-case labels, sticky Save button)
- [x] `app/settings.tsx` — Settings root with TopBar, plain rows, aligned switches, Business partner support
- [x] `app/account/language.tsx` — searchable Language picker, checkmark on selected, instant apply
- [x] `app/account/appearance.tsx` — Appearance picker (3 radio rows: Light / Dark / System, instant apply & persisted)
- [x] `app/account/places.tsx` — Saved places (list rows, Home/Work/Other, add/edit sheet, map pick link, delete dialog)
- [x] `app/account/payments.tsx` — Payment methods (Cash / Vonix Business radio rows, honest card-linking note)
- [x] `app/account/wallet.tsx` — Wallet balance (`formatCurrencyAMD`) & promo code availability
- [x] `app/account/favorites.tsx` & `app/account/invite.tsx` — Favorites empty state & Invite share flow
- [x] `app/account/notifications.tsx` — Notification preferences with aligned switches
- [x] `app/account/safety.tsx` — Trusted contacts (list, add sheet, delete dialog), trip-share switch, Emergency 112 dialog
- [x] `app/account/security.tsx` — Security & sign-in status rows
- [x] `app/account/help.tsx`, `app/account/legal.tsx`, `app/account/about.tsx`, `app/account/delete.tsx` — FAQ/Help, Legal tabs, About with protected `<VonixLogo />`, Delete account flow
- [x] `app/support.tsx` — Support chat aligned with `TopBar`, `useTokens()`, `IconButton`, `RatingStars`, `BottomSheet`
- [x] Deleted unused legacy components `components/GlassCard.tsx` and `components/PremiumIconBadge.tsx`

---

## Phase 2 — Auth & Partner Onboarding

### Customer Auth
- [ ] Welcome / Auth entry screen (Continue with phone, Google, Apple on iOS, Email; official marks; adapter-gated visibility)
- [ ] `app/whatsapp-otp.tsx` + `components/PhoneNumberInput.tsx` + `components/TurnstileChallenge.tsx` — Phone entry ("Enter your phone number", searchable country picker with flags) & OTP verification (separate boxes, auto-focus/paste/auto-submit, resend countdown, change number; no WhatsApp naming/green tile)
- [ ] Email auth screens/adapter (sign in, register, forgot password, email verification, inline validation, show/hide password)
- [ ] Error/loading/rate-limit/offline states & checkout/ride-request auth gate (browsing open to all)

### Partner Auth & Onboarding
- [ ] `app/landing.tsx` — partner landing / role entry
- [ ] `components/PartnerOnboarding.tsx` — role selection (Driver, Moped, Cargo, Restaurant, Shop), step progress, document upload cards (empty/uploaded/in review/rejected), payout details
- [ ] `components/RestaurantBusinessOnboarding.tsx` — merchant onboarding forms
- [ ] `app/verification.tsx` & `components/IdentityVerification.tsx` — verification flow
- [ ] `components/PartnerVerificationBlock.tsx` & `components/PartnerAccessGate.tsx` — approval status & access gate

---

## Phase 3 — Customer Home & Primary Navigation

- [ ] `app/(tabs)/_layout.tsx` — BottomNav (Home, Orders, Account; no glow)
- [ ] `app/(tabs)/index.tsx` — flat header logo, avatar, greeting, "Where to?" + universal search
- [ ] Services section: 1 large Ride card + uniform neutral grid (Moped, Meals, Markets, Pharmacy, Beauty, Freight)
- [ ] Active order / trip top card (shown only when active, live status + Track button)
- [ ] Recent places vertical rows with swipe/X remove (Smart picks & Suggestions merged)
- [ ] Promo banners (`components/CampaignBanner.tsx`) shown only when real promos exist
- [ ] `app/index.tsx` — role-aware startup redirect
- [ ] `app/(tabs)/services.tsx` & `app/+not-found.tsx` — alignment / fallback

---

## Phase 4 — Food, Shop, Pharmacy, Beauty (Customer)

### Discovery & Store Pages
- [ ] `app/services/meals-hub.tsx` — category hub (no gradient hero / no emoji)
- [ ] `app/services/food.tsx` & `components/FoodDiscovery.tsx` — Restaurants / Food listing (address selector, search, horizontal categories, filter chips, sections)
- [ ] `app/services/retail.tsx` — Groceries, Pharmacy, Beauty, Shops listing (category-specific copy, no restaurant art)
- [ ] Store card — photo radius 12–16, white time pill, heart, offer badge, no chevron
- [ ] Store detail page — hero photo + round white back/search/share/favorite, info header, delivery/pickup toggle, free-delivery hint, sticky category TabBar with scroll sync, in-store search
- [ ] Food dish rows & Dish options `BottomSheet` (allergens, dietary tags, required/optional groups, notes, stepper, Add to order)
- [ ] Shop product row/grid with inline stepper
- [ ] Pharmacy flow (search, product rows, prescription notice & prescription photo/file upload step, regulation notes)
- [ ] Beauty flow (services/products with duration & price, backend-gated booking)

### Cart, Checkout, Tracking, Orders & Wallet
- [ ] `components/CartScreen.tsx` & `StickyCartBar` — items, steppers, notes, substitution preference, min-order progress, real upsells, promo code, real breakdown
- [ ] `components/CheckoutScreen.tsx` — flat sections with dividers (delivery address/map thumb/access codes/leave-at-door, ASAP/schedule, payment radios, promo, cutlery toggle, notes, summary, tip chips, idempotent sticky Place order)
- [ ] `app/order-tracking.tsx`, `components/OrderTrackingCard.tsx`, `components/ActiveFoodOrdersDrawer.tsx`, `components/ActiveOrdersStack.tsx` — live map, real ETA/arrival bubble, timeline, courier card (masked call/msg), help, cancel dialog, post-delivery tip
- [ ] `app/(tabs)/activity.tsx` — Orders tab (Active / Past tabs, store photo, date, items summary, total, StatusPill, Reorder)
- [ ] `components/OrderRatingScreen.tsx` & `app/rate.tsx` — receipt, stars, reason chips, comment, report problem
- [ ] Saved addresses, Favorites, Payment methods, Wallet & promo codes screens/sheets (`components/NativeDatePickerField.tsx`)

---

## Phase 5 — Ride, Moped, Cargo (Customer)

### Destination, Booking & Service Variants
- [ ] `app/search.tsx` & `components/SearchBar.tsx` — "Where to?" destination search (recent, Home/Work, highlighted matches, "Set on map")
- [ ] `app/location-picker.tsx` & `components/PinpointPanel.tsx` & `components/map/CenterPin.tsx` — pickup adjust draggable map & suggested pickup points
- [ ] `app/services/rides.tsx`, `app/ride-selection.tsx`, `app/reserve.tsx`, `components/ServiceBookingScreen.tsx` — full-screen map, floating 44px back button (no top stats card), 3-snap bottom sheet
- [ ] Address block (pickup dot, dropoff pin, connecting line, sentence-case labels, up to 3 stops, swap, tap to edit) & `components/RouteStopsSheet.tsx`
- [ ] `components/VehicleOptionCard.tsx` & `components/ServicePicker.tsx` — uniform vehicle cards, single-line names, seats, real per-class ETA or "—", price, selected border, "No cars available"
- [ ] `components/RideOptionsSheet.tsx` — schedule, note, child seat, pet, luggage, passengers, promo, split fare, share trip, surge explanation sheet, payment sheet
- [ ] `app/services/moped.tsx` & `app/delivery.tsx` — Moped flow (helmet info, 1 passenger)
- [ ] `app/services/cargo.tsx` & `app/cargo.tsx` — Cargo flow (van/truck capacity, load description, weight/size, helpers, floor/elevator, photos, contacts, multi-stop, POD summary)

### Trip Lifecycle, Map & Real ETA
- [ ] `app/map.tsx`, `components/NavigateCard.tsx`, `components/DriverStatusCard.tsx`, `components/TripRatingSheet.tsx`, `components/PostRideSupportCard.tsx`, `components/DriverStaleBadge.tsx` — searching, driver found (plate box, PIN, masked call/msg, share, safety, cancel fee), driver arrived (waiting timer), in trip, completed (breakdown, rating, tip, receipt), cancelled/failed/no drivers/offline/scheduled list
- [ ] `components/map/VonixMap.tsx`, `components/RideMap.tsx`, `components/MapContent.tsx`, `constants/mapStyle.ts`, `components/map/VonixRoute.tsx`, `components/MapPin.tsx`, `components/MapVehicleMarker.tsx`, `components/map/NavigationArrowMarker.tsx` — light/dark MapLibre themes, language labels, 5px blue route with white casing, pickup/dropoff/stop markers, live vehicles, non-overlapping recenter
- [ ] Real ETA & arrival time engine (`arrival = now + duration`, `Intl` formatting, 10–15 s throttling, loading/offline/error states, unit tests with mocked clock)

---

## Phase 6 — Vonix Business (Partner Apps)

### Driver / Moped / Cargo
- [ ] `app/driver/_layout.tsx`, `app/driver/index.tsx`, `app/driver/dashboard.tsx`, `app/driver/active-dispatch.tsx`, `app/driver/profile.tsx`, `app/driver-dashboard.tsx`, `app/moped/index.tsx`, `app/dashboard/driver.tsx`, `app/dashboard/moped.tsx`, `app/dashboard/cargo.tsx`
- [ ] `components/DriverBusinessDashboard.tsx` — map home, Go online/offline control, status pill, demand layer, earnings pill, offline-confirmation sheet, reconnecting state
- [ ] Incoming request overlay — pickup, drop-off, distance, price, countdown ring, Accept / Decline
- [ ] Active trip stepper sheet — navigate, arrived, start, navigate, complete + Cargo load details & proof-of-delivery
- [ ] Earnings panels — week selector, blue bar chart, breakdown, payout history, cash out
- [ ] Driver documents, vehicle info, inbox, account

### Merchant (Restaurant / Shop / Pharmacy)
- [ ] `app/restaurant/_layout.tsx`, `app/restaurant/index.tsx`, `app/restaurant/business-onboarding.tsx`, `app/restaurant-manager/_layout.tsx`, `app/restaurant-manager/index.tsx`, `app/driver/restaurant.tsx`, `app/dashboard/restaurant.tsx`, `app/dashboard/shop.tsx`, `app/dashboard/[role]/[view].tsx`
- [ ] `components/RestaurantDashboard.tsx` — open/closed switch, pause orders, StatCards, promotions, reviews, reports, payouts/invoices, staff, store profile
- [ ] `components/RestaurantKitchenTerminal.tsx` — full-screen new-order alert (accept, reject reason, prep time), orders tabs (New, Preparing, Ready, Completed, Cancelled), order details
- [ ] `components/RestaurantMenuManager.tsx` — categories, item form (photo, price, options, availability, stock, bulk edit, barcode scan)

### Admin & Partner Shared Chrome
- [ ] `app/admin-dispatch.tsx` — dispatch monitoring, filters, searchable tables
- [ ] `app/admin-verification.tsx` — partner approval & document review
- [ ] `app/dashboard/index.tsx` — role selector & overview
- [ ] `components/PartnerDashboardLinks.tsx`, `components/PartnerDashboardDetail.tsx`, `components/PartnerProfileMenuButton.tsx`, `components/BusinessDemoBanner.tsx`, `components/PartnerOfflineSandbox.tsx`

---

## Phase 7 — Cleanup, Security, Verification

- [ ] Global scan & cleanup: zero emoji, zero hard-coded colors in UI, zero ALL-CAPS labels, Inter font everywhere, zero Modal/BlurView/Alert.alert/ActionSheet/LinearGradient/FABs, zero PII console logs
- [ ] Security audit: tokens only in secure storage, logout clears user state, `git diff` scan for secrets/credential URLs/PII
- [ ] Full checks: `npx tsc --noEmit`, ESLint, Jest suite, `git diff` protected-files verification
- [ ] Final `UI_INVENTORY.md` sign-off
