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

7. **i18n, RTL & protected `services/language.tsx`**:
   - `services/language.tsx` is protected and currently defines `en | ru | hy | fr`.
   - UI components use `writingDirection: "auto"`, `I18nManager.isRTL` / directional icon mirroring (`arrow-back` / `chevron-forward`), and a UI-layer localization/plural helper (`components/ui/format.ts`) for currency, plurals, and RTL layout readiness. Full native Arabic (`ar`) RTL and Spanish (`es`) dictionary support inside `services/language.tsx` is logged in `BACKEND_NEEDS.md` because `services/` is protected.

8. **Connectivity / Offline banner**:
   - `services/connectivity.tsx` is protected. Its visual styling and any UI-layer `"Back online"` toast integration will be handled in the UI layer (`Layout` / `ToastProvider` in `components/ui/`) without altering connectivity probe logic in `services/connectivity.tsx`.
