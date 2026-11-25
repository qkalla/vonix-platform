# Vonix UI Redesign Progress

Branch: `ui-redesign` (base: `main` at `c21498d`).

## Completed
- [x] **Phase 0**: Discovery docs (`PROTECTED_FILES.md`, `UI_INVENTORY.md`, `BACKEND_NEEDS.md`, `DECISIONS.md`), design tokens (`constants/tokens.ts`), formatting/navigation helpers, all shared `components/ui/` primitives, `ScreenHeader`, `ModalAtmosphere`, `TabBarIcon` (`289912a`).
- [x] **Phase 1**: Account tab (`app/(tabs)/account.tsx`), Settings (`app/settings.tsx`), Support (`app/support.tsx`), and 15 dedicated `app/account/*` subpages; removed unused `GlassCard.tsx` and `PremiumIconBadge.tsx` (`de4f15f`).
- [x] **Changes 1–3 & Color Check**: Removed AR/ES/RTL scope, created `DEV_RUN.md` and `NATIVE_CHANGES.md`, verified `#0066FF` / `#FFFFFF` / `#F3F6FA` tokens against `main`.
- [x] **Phase 2 (Customer Auth)**: Welcome screen (`app/welcome.tsx`), Phone/OTP screen (`app/whatsapp-otp.tsx` - removed WhatsApp branding, renamed to "Enter your phone number"), Email auth screens (`app/auth/email.tsx` - sign in, register, forgot password, verification, inline validation, show/hide password), i18n keys for all 4 supported languages. Email auth hidden behind adapter (backend not ready - recorded in `BACKEND_NEEDS.md`).

- [x] **TASK A — Connection Recovery**: Unified "No connection" banner (`components/ConnectionRecoveryBanner.tsx`) + UI-layer hook (`components/ui/useConnectionRecovery.ts`) replacing old `ConnectivityBanner` in `services/connectivity.tsx`. Single state for no network / server unreachable: shows "No connection" via i18n. Up to 5 read-only checks ~3s apart + up to 1s jitter, stops on first success. After 5 failures: stops polling, shows "Retry" button with single-action lock. Immediate re-check on network regain or foreground. `onReconnect` callback for screen data refresh. "Back online" toast (~2s) on recovery. Pauses when backgrounded, clears timers on unmount, no double loops. Full-width flat banner under status bar with `wifi-off` icon, screen-reader live announcement, light/dark mode via tokens. Unit tests in `components/__tests__/useConnectionRecovery.test.tsx`.

## Remaining
- [ ] **Phase 2 (Partner Auth)**: `app/landing.tsx`, `components/RestaurantBusinessOnboarding.tsx`, `app/verification.tsx`, `components/IdentityVerification.tsx`, `components/PartnerVerificationBlock.tsx`, `components/PartnerAccessGate.tsx`
- [ ] **Phase 3**: Customer Home & BottomNav
- [ ] **Phase 4**: Food, Shop, Pharmacy, Beauty, Cart, Checkout, Order tracking, Orders tab
- [ ] **Phase 5**: Ride, Moped, Cargo, Map styles, Real ETA engine + unit tests (Addendum A, B, C)
- [ ] **Phase 6**: Vonix Business (Driver/Moped/Cargo, Restaurant/Shop/Pharmacy, Admin)
- [ ] **Phase 7**: Global Cleanup, Security Scan, Full Verification & Final Report