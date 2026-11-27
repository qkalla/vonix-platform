# Vonix Design & Engineering Decisions

Decisions made autonomously during the `ui-redesign` effort (so work proceeds cleanly without blocking on open questions).

## Phase 0: Discovery & Foundations

1. **Git branch hygiene with pre-existing worktree changes**:
   - Branched `ui-redesign` from `main` (`c21498d`) without modifying `main`.
   - Protected paths that had pre-existing uncommitted worktree edits at branch creation are left unstaged and untouched; every task commit stages only the specific non-protected files changed for that task.

2. **Icon library**:
   - Use **`Ionicons`** from `@expo/vector-icons` as the single icon library across the entire app.
   - Rationale: Already installed and used in 40+ screens/components, avoids adding native dependencies or breaking dev clients built before new native bindings, and keeps a consistent stroke/filled aesthetic.
   - No emoji characters and no hand-drawn SVG UI icons anywhere in the app. Official Apple and Google SVG/image marks will be used only on the Welcome/Auth buttons in Phase 2.

3. **Design tokens (`constants/tokens.ts`) & Theme bridge**:
   - `constants/tokens.ts` is the single source of truth for light/dark color palettes, typography (`Inter`), spacing (`4/8` grid, `16–20` screen padding), radii (`12` buttons/inputs/photos, `16` cards, `20` dialogs, `24` top sheet radius, `9999` pills/chips/avatars), floating-only shadow (`shadows.floating`), and scrim (`rgba(0, 0, 0, 0.4)`).
   - Preserves Vonix Electric Blue `#0066FF` and Pure White `#FFFFFF` exactly.
   - Dark mode background uses `#0B0B0F` (matching `PROJECT_RULES.md`), elevated surfaces `#161922` / `#1E222D`, 1px borders `#2B3140`, and high-contrast ink `#F5F7FA` (≥4.5:1 contrast).
   - `constants/Theme.ts`, `constants/designSystem.ts`, and `constants/Colors.ts` bridge to `constants/tokens.ts` so existing screens continue to compile without runtime regressions while we migrate them phase by phase.
   - Components must read live colors from `useTokens()` (`components/ui/useTokens.ts`, driven by `useAppTheme().darkMode`) instead of static `Theme.colors.*` so Android and manual Appearance toggles switch instantly without relying on iOS-only `DynamicColorIOS`, while `constants/tokens.ts` stays a pure leaf module with zero circular service imports.

4. **Typography & formatting**:
   - Font family: `Inter` (`Inter_400Regular`, `Inter_500Medium`, `Inter_600SemiBold`, `Inter_700Bold`).
   - Scale: screen title `28`, section title `20`, card title `16–17`, body `15–16`, label `14` (500), caption `12–13`.
   - `fontVariant: ["tabular-nums"]` on all monetary amounts, timers, ETAs, distances, and counts.
   - Sentence-case labels everywhere; never ALL-CAPS tracking styles.
   - Currency format helper `formatCurrencyAMD(amount)` renders consistent `"1 100 ֏"` spacing and symbol across all screens.

5. **Double-tap lock & navigation lock**:
   - Every shared pressable (`PrimaryButton`, `SecondaryButton`, `TextButton`, `DangerButton`, `IconButton`, `Chip`, `ListRow`, `Checkbox`, `Radio`, `Stepper`, `TabBar`, `BottomNav`, `StickyCartBar`, `Select`, `Dialog` action buttons, `RatingStars` interactive stars) uses `useLockedPress` (in-flight async lock + 600 ms repeat cooldown).
   - Navigation back & push helper in `components/ui/navigation.ts` provides `useSafeBack(fallbackRoute)`, Android `BackHandler` integration, and `useLockedNavigation()` to prevent double pushes and unintended home flashes (returns via `router.back()` when `router.canGoBack()` is true, and uses the explicit fallback only when there is no history).

6. **Overlays & native modal replacement**:
   - All shared overlays (`BottomSheet`, `Dialog`, `Select`) use plain black 40% scrim (`tokens.colors.scrim = "rgba(0,0,0,0.4)"`) with no blur and no tint.
   - `Select` renders inside the shared `BottomSheet` instead of a custom centered `<Modal>`.
   - `BottomSheet` supports swipe-to-dismiss via drag handle gesture (`GestureDetector` + `Reanimated` or `PanResponder`), 24px top radius, content-sized up to 90% max height, keyboard avoidance, and bottom safe-area insets.
   - `Dialog` renders centered with radius `20` and standard two-button (`secondaryAction` + `primaryAction`) layout with `useLockedPress`.

7. **i18n, plurals & protected `services/language.tsx`**:
   - `services/language.tsx` is protected and supports the 4 app languages: `en | ru | hy | fr`. Arabic and Spanish are website-only and out of mobile app scope.
   - UI components use `components/ui/i18n.ts` and `components/ui/format.ts` (`formatCountLabel` / `formatCurrencyAMD`) for clean pluralization across the supported languages without editing protected `services/language.tsx`.

8. **Connectivity / Offline banner**:
   - `services/connectivity.tsx` is protected. Its visual styling and any UI-layer `"Back online"` toast integration will be handled in the UI layer (`Layout` / `ToastProvider` in `components/ui/`) without altering connectivity probe logic in `services/connectivity.tsx`.

## Phase 3–4: Home, Food, Retail & Checkout redesign

9. **Home is a flat service surface, not a map sheet.**
   - Removed `LinearGradient`, `MetallicFrame` from the main layout, `buildPredictivePicks`, the Smart picks and Suggestions rails, the estimated-fare/live-multiplier card, the floating AI button, the floating orders button and the fabricated "Popular nearby" restaurant cards (they had hard-coded names, ratings and fees, which violates the truthful-data rule).
   - Service grid: rows of 2 / 3 / 1 full-width tiles, every tile on `tokens.colors.surface` with `tokens.radii.card`, imagery bottom-right with `resizeMode="contain"` at 88/72 px heights so nothing is clipped.
   - Service tiles navigate to their existing routes; the store selection that used to come from `dispatch(setService(...))` is still performed by the destination screens (`/ride-selection`, `/delivery`, `/cargo`), so no booking hook or reducer was rewritten.
   - "Recent" is now a vertical list of `getRecentPlaces()` rows with a dismiss `IconButton`; it renders nothing when empty.
   - The connection banner already lives above the navigation stack (`ConnectionRecoveryBanner` in `app/_layout.tsx`) and now sits outside the scroll content, so it no longer overlays Home or leaves a gap.

10. **Assistant moved to Account > Help.**
    - `/account/assist` hosts the existing `AIAssistantSheet` unchanged (same props, same staging behaviour). Help's primary action opens it; the old `/support` chat row remains.

11. **Listing cards avoid unverifiable claims.**
    - `FoodRestaurant` exposes rating, ETA, distance and `minimumOrderAmd` but no per-store delivery fee, so cards show rating · category · distance and the district. No "Free delivery" text is invented; the real fee still comes from `getFoodCheckoutQuote` on checkout.
    - Restaurant/Store cards show a `Skeleton`-style block while the photo loads and the store initial when it fails, plus a white ETA pill and a heart toggle.

12. **Category rails use the shared assets only.**
    - Food categories map to `assets/categories/food/*` via the existing `browseCategoryArt`; "All" is `grid-outline`. No hero card, no edge-touching label, 16 px padding on both ends of the rail.
    - Retail per-vertical rails use the sub-category assets from the inventory (shop → electronics/gifts/household, pharmacy → vitamins/pain/cold flu/first aid/skincare/baby, beauty → skincare/haircare/cosmetics/bouquets, grocery → vegetables/dairy/meat/seafood/bakery/beverages/snacks/household).

13. **Status icons are centralized.**
    - `components/OrderStatusIcon.tsx` owns `getOrderStatusIcon(orderType, status, vehicleHint)` and the 1.0 → 1.05 → 1.0 (600 ms in / 600 ms out) native-driver pulse that only runs while the order is active. `ActiveOrdersStack` and `OrderTrackingCard` both use it in their status pill.

14. **Splash entrance without new native work.**
    - `react-native-reanimated` is already a dependency, but the whole app renders with React Native's `Animated`. To keep one animation system and zero native risk, the Home entrance (logo → search → staggered tiles) uses `Animated.timing` + interpolations, gated by `useSplashEntrance()` which is flipped by `markSplashHidden()` in the exact place `SplashScreen.hideAsync()` already runs. No dependency, plugin or native file changed.

## Stage 1: Motion engine, live GPS origin, ride rescue

15. **Tactile motion lives in one module.**
    - `components/ui/VonixMotion.tsx` exports `TapScale` (110 ms ease-out to 0.97 with a Light impact haptic, all `useNativeDriver: true`), `useChoreographedSplashEntrance()` (one native-driven value; logo → location pill → search +80 ms → tiles cascading at 50 ms steps) and `InlineOfflineBanner`. `services/haptics.ts` gained a `tapHaptic`-equivalent usage via the existing optional `impactHaptic`.
    - `PrimaryButton`/`Button` now scale on press inside an `Animated.View` wrapper, `TapScale` drives Home tiles, the location pill, schedule pill, rating actions and Recent rows; vehicle cards, the ride confirm CTA and the plans on the booking sheet use the same press language.

16. **Real automatic origin, no invented address.**
    - `components/autoOrigin.tsx` + `hooks/useLiveOrigin.ts` resolve, in order: cached last origin → cached GPS permission → last-known position → `getCurrentPositionAsync` (Balanced, 6 s ceiling) → `reverseGeocode` (4 s ceiling). A coordinate fallback is only used when geocoding fails, and it prints the real lat/lng.
    - Home, Food and Retail read the same store; labels are the resolved street/district, otherwise `"Locating..."` then `"Set your location"` (tappable → `/location-picker`). The literal `"Erebuni, Yerevan"` is gone from `app/(tabs)/index.tsx`.
    - `hooks/` and `services/` remain protected: the new logic sits in components, reusing `reverseGeocode` and the booking store exactly as before.

17. **Ride dispatch is explicit.**
    - Home's Rides tile dispatches `setService("taxi")` before pushing `/ride-selection`, so Express/Cargo never leaks into a ride. `app/services/pharmacy.tsx` is a thin `Redirect` into `/services/retail?vertical=pharmacy`, and Retail honours that param, so the tile cannot 404.

18. **Ride screen geometry.**
    - Offline shows a single 1-line `Offline · cached estimates` note (no banner card, no shimmer), the sheet ceiling rose to 68% of the window so cards + CTA are whole, and the tariff cards are 124×≥116 with `flexWrap` title row and an inline `N min` beside the name instead of a badge on the roof.
    - Map pins are the new `LetterPin`/`RidePlacePin` (A = pulsing-free minimal blue dot with ring, B = rounded ink pin with a blue ground accent); `edgePadding` top rose 210 → 268 so pins and route clear the floating ETA card. The place card only shows the real reverse-geocoded description — invented `4.9` grades and entrance notes were removed.

19. **Error boundary & welcome.**
    - `components/VonixErrorBoundary.tsx` wraps the root stack (`Something went wrong`, Try again, Return Home). Welcome now has an atmospheric flat header, an animated logo settle, whatsapp/email CTAs via `TapScale`, and email is enabled (it routes to the existing `app/auth/email`).
