# Vonix — Complete Execution PHASES.md

Branch: `ui-redesign` (base: `main` at `c21498d`)
Target physical device: iPhone 15 Pro (`I1@`, iOS 27.0, UDID `00008130-0012214126F8001C`)

## Phase 0 — Environment & Baseline Verification
- [x] Verify `git status` clean (all frontend/backend code preserved)
- [x] Verify physical device `11@` (iPhone 15 Pro) connected via `xcrun devicectl`
- [x] Verify iOS workspace/scheme: `ios/Vonix.xcworkspace`, scheme `Vonix`

## Phase 1 — Home Screen Architecture & Design
- [x] Top location bar: current address + "Where to?" search + `Now` time pill
- [x] Primary Row: Rides (Fast pickup + 3D car) + Meals (Restaurants + 3D meal)
- [x] Secondary 3-col row: Markets, Pharmacy, Express (balanced grid)
- [x] Wide bottom card: Cargo (Moving & transport + 3D cargo van)
- [x] NO category filter strip on Home screen
- [x] NO overflowing images outside card boundaries (`overflow: 'hidden'`)
- [x] NO white/grey frames around 3D assets
- [x] Dark Mode text contrast fix (#0B0B0F surfaces, high-contrast titles/subtitles/prices/badges)
- [x] Bottom Nav labels: Home / Orders / Account (replace `tabs.home`, `tabs.orders`, `tabs.account`)

## Phase 2 — Smart Activity & Category Resolver + 3D Model Library
- [ ] Smart Activity & Category Resolver (merchant activity + product catalog → category pills)
- [ ] Fix Sweet House · Candy & Chocolates: candy/sweets categories, not beauty
- [ ] 3D model registry for all categories (oils, sweets, chocolates, cakes, nuts, dishes, market, grocery, pharmacy, express, cargo)
- [ ] Zero broken `X` placeholders, zero duplicated mismatched categories
- [ ] Storefront product cards: titles not colliding with +/- controls, graceful truncation, AMD prices

## Phase 3 — Remaining Screen & UX Fixes
- [ ] Ride Booking Sheet: "Confirm ride" button layout (no squished/wrapped text)
- [ ] Shops/Pharmacy/Beauty: remove empty black void between strip and filter chips
- [ ] Replace broken `X` icons with real 3D/vector icons
- [ ] Fix ugly truncation where labels fit cleanly
- [ ] Empty category states intentional/helpful/clean
- [ ] Yandex-grade map pins + reverse-geocoded place/street/grade info
- [ ] Checkout: zero overlapping floating buttons, clean AMD totals
- [ ] Dynamic order progress bar (service type × stage × vehicle: moped/car/cargo/kitchen/prep)

## Phase 4 — Standalone Release Build & Install on iPhone 15 Pro
- [ ] Build `Release` configuration `.app` with embedded JS bundle + assets
- [ ] Verify `main.jsbundle` exists inside `Vonix.app`
- [ ] Uninstall old dev-client build, install Release `.app` on `11@`
- [ ] Launch app, verify no "Development Build" / "Searching for development servers..." screen
- [ ] Clean up temp build artifacts

## Phase 5 — Final Verification & Report
- [ ] `git status` clean (no lost code)
- [ ] Report exact modified files and verification results