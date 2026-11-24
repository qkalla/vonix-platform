# Vonix — Full Work Handoff (for Copilot / any assistant)

Two repos on this Mac. Everything below is committed and deployed/installed.

## Repos & state

| Repo | Path | Branch | Latest commit |
|---|---|---|---|
| Mobile app (Expo RN, client + business) | `/Users/macbook/Desktop/vonix` | `main` | `c21498d` |
| Marketing website (Vite + React) | `/Users/MacBook/Desktop/vonixride-live` | `main` + `gh-pages` | `081deb8` / `959b57c` |
| Reference only — DO NOT MODIFY | `/Users/MacBook/Desktop/ref-cloner-template` | — | — |

Live site: https://vonixride.live (deployed via `gh-pages` branch; `dist` output is committed flat at gh-pages root).
iPhone installs: both `Vonix` (`com.vonix.app`) and `Vonix Business` (`com.vonix.business`) built Release via xcodebuild and installed on the connected iPhone 15 Pro — standalone, no Metro/localhost.

## Brand system

- Colors: `#0066FF` Vonix blue, `#0B0B0F` ink, `#FFFFFF`, `#F6F6F6` daylight. No gold/amber branding, no third-party names, AMD currency, +374/Armenia context (Yerevan, Gyumri, Dilijan, Sevan, Zvartnots).
- Website: 6 languages EN/RU/HY/FR/AR(RTL)/ES via `src/i18n/*` merge-over-English fallback. Hash router in `src/router.ts`; instant scroll-to-top on navigation.
- App: 4 languages EN/RU/HY/FR via `services/language.tsx` `t()` with EN fallback. Theme via `services/theme.tsx` + `constants/Theme.ts`.

## Website (`vonixride-live`) — what exists

- Landing (PROTECTED structure): centered hero "One app for every ride in Armenia", only `Get Vonix app` + `Service app` CTAs, horizontal borderless `Our services` cards with `<`/`>` controls, `#0066FF` app section with `/VONIX ride-bphoto.png` phone (no tint/halo/overlap), earn blocks, download area, mega-footer. Mobile: Bolt-style full-screen menu overlay, single-line app button.
- Service pages `/services/rides|courier|cargo|orders`: banner → "Vonix in numbers" stat strip → "Why Vonix" → "Good to know" → AMD estimator → steps → CTAs.
- Earn pages `/earn` hub + `/earn/drivers|couriers|restaurants|fleet`: banner → stats → steps → perks → requirements → CTAs.
- `/business` (Vonix Business portal page), `/how-it-works`, `/guide`, `/download`, `/cities`, `/about`, `/contact`, `/privacy`, `/terms`.
- `/food` — food & markets hub: banner, intro transition card, search, categories (restaurants/markets/pharmacy/flowers/stores), popular dishes, AMD-priced inspirations, client-side filter.
- `/account` — profile card, Vonix Pay/card/cash payments, saved places, promos, safety/help, partner-role grid → `/earn/*` + `/join`.
- `/join` — partner onboarding wizard: role select (driver/courier/merchant/fleet w/ vehicle images) → phone → 6-digit code step (30s resend countdown, 3-resend rate limit, wrong-code state) → personal info (name, language, referral, fleet-owner toggle) → vehicle details (make/year/plate/color) OR company details (LLC/sole prop, reg no, tax ID, VAT, bank holder, IBAN, SWIFT) → document upload (ID front/back, bank proof, license/hygiene/vehicle-reg; dropzone, expiry, readability check) → success.
- Asset mapping discipline: landing cards use `cab.png`/`food.jpg`/`grocery.png`/`deliervy.png`/`cargoo.png`; inner pages use DISTINCT assets (`ride.png`/`delivery.png`/`cargo.png`/`market.jpg`); `art-1..5.png` = transparent 3D cutouts for food/account/partner sections. Portrait renders sit on neutral `#f4f6f9`, never tinted boxes. Zero `onrender.com` references.

## Mobile app (`vonix`) — what exists

- Expo Router + TypeScript + Redux + AsyncStorage/SecureStore. Two locked identities: `com.vonix.app` (client, `ios/`), `com.vonix.business` (partner, `ios-business/`). Identity files read-only per `AGENTS.md`.
- Customer tabs: home/map (UNTOUCHED), activity, account. Services: rides, meals-hub → food, retail, moped courier, cargo. Food ordering flow with timeline/tracking, saved places, payments, promos, safety.
- `app/services/meals-hub.tsx`: Vonix-blue→ink gradient intro hero with `art-2.png` artwork + category tiles (restaurants, groceries, boutiques, pharmacy/beauty, courier).
- `app/(tabs)/account.tsx`: profile edit, saved places, payments, settings, orders drawer, driver/partner portal link (customer sees "Earn with Vonix" → `/driver`, business sees dashboard).
- Business/partner: `PartnerOnboarding.tsx`, `IdentityVerification.tsx` (intro→documents→liveness→review), `RestaurantBusinessOnboarding.tsx` (tax ID, IBAN), `app/driver/*` (dashboard, profile w/ vehicle type/make/model/year/color/plate), merchant + fleet dashboards, admin-dispatch/admin-verification.
- Optional native modules MUST be probed via `requireOptionalNativeModule` (see `services/haptics.ts`, `services/navigationVoice.ts`) — never static imports.

## Key fixes already applied (latest commit `c21498d`)

- **Offline false-positives**: `services/connectivity.tsx` now probes `/health/live` (not dependency-checked `/health` which 503s on DB/Redis blips), requires **2 consecutive failures** before showing offline (~40s cold-start grace), 8s timeout. `services/api.ts` still marks available/unavailable per request — hysteresis handles flapping.
- **i18n**: added missing `food.category.burgers|cafes|bars|grocery` keys in en/ru/hy/fr (ids are plural; old singular keys remain for compat).
- **3D art**: `assets/3d/Unknown*.jpeg` re-matted with `isnet-general-use` (u2net was eroding subjects); `Unknown-4` uses baked artwork instead (white car body can't be segmented). Outputs: `*-cutout.png` + `assets/images/art-1..5.png`.
- **Avatars**: generic `person` icons replaced with `#0066FF→#0B0B0F` gradient + initials in driver profile, `PartnerProfileMenuButton`, business `settings.tsx`.

## Known issues / honest caveats

- **Backend**: production builds point at `https://vonix-platform.onrender.com` (`config.ts` `PRODUCTION_API_BASE`, `wss://` WS). Free-tier Render sleeps → first request may be slow; offline banner now tolerates this. Changing the API base requires a decision — do NOT guess a new URL.
- **Tests**: `npx jest services/__tests__` — connectivity/api/otp/partnerAuth pass. 5 suites fail PRE-EXISTING (unrelated): `courier.test.ts` (delivery parse), `mapStyle.test.ts` (name:hy label), `globalRoutes.test.ts` (fetch credentials), `driverDashboardStorage.test.ts`, `vonixApi.test.ts` (vehicle vs registration field).
- **Cutout verification**: art re-mattes are statistically sound but not human-verified — eyeball `art-1/2/3/5` on device; bake any that still erode.
- App language coverage is 4 (en/ru/hy/fr); website is 6 (+ar RTL, es). Native ar/es not implemented.
- `pnpm-workspace.yaml` has a stray `allowBuilds` placeholder line — left uncommitted, harmless but should be cleaned.

## Verify commands

- Website: `cd /Users/MacBook/Desktop/vonixride-live && npx tsc -p tsconfig.app.json --noEmit && pnpm build` → deploy: commit `dist` output flat onto `gh-pages`, push `main` + `gh-pages`.
- App: `cd /Users/macbook/Desktop/vonix && npx tsc --noEmit -p tsconfig.json`
- iOS build: `xcodebuild -workspace ios/Vonix.xcworkspace -scheme Vonix -configuration Release -destination 'generic/platform=iOS' -allowProvisioningUpdates build` (same for `ios-business/VonixBusiness.xcworkspace` scheme `VonixBusiness`). **Run sequentially** — parallel builds race on `expo-modules-jsi` DerivedData and fail with "database is locked".
- Install: `xcrun devicectl device install app --device 00008130-0012214126F8001C <path-to-.app>`

## Working rules

- Never modify `ref-cloner-template`, locked identity values in `app.json`/`app.config.js`, or native identity assets under `ios/`/`android/`.
- Never invent image URLs — only use files that exist in `public/` / `assets/`.
- Don't reuse a landing card image on its own inner/earn page when a distinct local asset exists.
- Home hero/landing structure is protected — change shared styles/routes only when required.
