# VONIX MASTER SPEC (for the coding agent)

Repo: `/Users/macbook/Desktop/vonix`. Work on a task branch off `main`
(`feat/…`, `fix/…`, `chore/…`). `main` is protected: never push to it, never
merge into it, never force anything.

Products: **Vonix** (customer app), **Vonix Business** (driver, courier, cargo,
merchant app), **VONIX OPS** (`admin-web/`), **backend** (`backend/src`,
PostgreSQL via Prisma, Redis, Cloudflare R2).

Read this whole file at the start of every session. Then read `MASTER_TODO.md`
and continue from the first unchecked task. Do nothing outside the current task.

## 0.0 REPO STRUCTURE (verified)

| Surface | App ID | Paths | Stack |
|---|---|---|---|
| Vonix (customer) | `com.vonix.app` | `app/` (expo-router), `components/`, `services/`, `hooks/`, `store/`, `constants/`, `assets/` | Expo SDK / React Native / TypeScript |
| Vonix Business | `com.vonix.business` | `app/business/`, `app/driver/`, `app/dashboard/`, `app/store/`, `app/restaurant-manager/`; native project `ios-business/`; variant `VONIX_APP_VARIANT=business` | Same codebase, separate native identity |
| Backend | — | `backend/src` (routes in `backend/src/routes/`), `backend/prisma`, `backend/test`, `backend/scripts` | Fastify, Zod, Prisma, Redis, Docker |
| VONIX OPS | — | `admin-web/index.html`, `admin-web/app.js` (~7k lines), `admin-web/styles.css`, `admin-web/partner.*`, `admin-web/support-widget.js` | Vanilla JS, no build step |
| Deploy / infra | — | `render.yaml`, `deploy/` (DigitalOcean, HA), `eas.json`, `backend/Dockerfile` | Render + Cloudflare edge |

Key conventions:

- Design tokens live in `constants/tokens.ts`; shared UI in `components/ui/`
  (`kit.tsx`, `primitives.tsx`, `buttons.tsx`, `inputs.tsx`, `overlays.tsx`).
- i18n lives in `services/language.tsx` (locale set `en`, `ru`, `hy`, `fr`)
  and `components/ui/i18n.ts` (UI overrides).
- The pricing owner is `backend/src/pricing.ts`; the canonical service map is
  `SERVICE_REGISTRY.md` (extend it, do not fork it).
- Protected native identity: `app.json`, `app.config.js`, `ios/`,
  `ios-business/`, `android/`, icons, splash, `assets/3d`.
- Repository instruction rules: `AGENTS.md`, `PROJECT_RULES.md`,
  `SECURITY_CHECKLIST.md`, `SPEED_RULES.md`, `DESIGN_SPEC.md`.

---

## 0. SESSION PROTOCOL (this must survive usage limits and crashes)

1. First action of every session: `git status`, `git log --oneline -8`, read `MASTER_TODO.md`. If `MASTER_TODO.md` does not exist, create it from section 3 (one checkbox per task, with a `commit:` field).
2. If the working tree is dirty from a session that was cut off, run `git diff --stat`. Finish that task if the diff clearly belongs to it. Otherwise stash it and say so in the report. Never discard work silently.
3. Work on ONE task at a time. Commit WIP often (`wip(Tn): <what>`) at least every 30 minutes of work and after every sub-step, so a cut-off loses almost nothing. When the task is done: run the gates, make the final commit (`feat(Tn): ...`), tick the box, write the commit hash, write `NEXT: Tn+1` on line 1 of `MASTER_TODO.md`, then STOP and wait.
4. The user will only say `continue`. That means: do the next unchecked task per this protocol.
5. Keep these state files current: `MASTER_TODO.md`, `SERVICE_REGISTRY.md`, `DEPLOY_NOTES.md` (migrations in order, env vars, routes, allowlist entries, rollback), `MANUAL_STEPS.md` (what the human must do), `BACKEND_NEEDS.md`, `DUPLICATES.md`.
6. Sequential work only. No parallel sub-agents. `grep` before reading a file. Never re-read a file you already read this session. Never print secrets; show at most the first 4 characters.
7. If a task is too big for one session, split it into sub-steps inside `MASTER_TODO.md` and commit each.

---

## 1. HARD RULES (apply to every task)

### 1.1 No duplication (the user hates this)
- Before creating ANY new file, function, component, route, table or hook: search for an existing equivalent (`grep -ril` on 3 to 5 keywords). Write what you found and your decision in `SERVICE_REGISTRY.md` (purpose, path, owner module).
- ONE of each: pricing module, promo engine, routing/distance service, API client, i18n, design tokens, table component in OPS, save hook in Business, campaign carousel. Extend the existing one.
- Forbidden file or symbol names: `*V2`, `*New`, `*Copy`, `*Final`, `*Temp`, `*Old`, `utils2`. 
- If you find two implementations of the same thing: list both in `DUPLICATES.md`. If one is clearly unused (no imports, verified by grep), delete it in a separate `chore(dedupe)` commit. If both are used, route new code through the one that production paths use and leave the other listed.
- Never rewrite a working screen, navigation, theme or API contract. Surgical edits only.

### 1.2 Protected (do not touch)
Brand colors (`LightPalette`, `DarkPalette`, `BrandTokens` hex values), logo files, all 3D models and their rendering code (`assets/3d`), main navigation structure, iOS native project files (record needed native changes in `NATIVE_CHANGES.md`). Category and listing structures may only be changed where a task says so.

### 1.3 Git and safety
- Stage specific files only. Never `git add -A`. Never commit `audit/` or any secret. Never `git push`, `git merge`, `git rebase`, `git reset --hard`, force anything. Never run builds, simulators, deploys or migrations against a real database.
- Schema changes are additive only (nullable or defaulted columns, new tables). List every migration in `DEPLOY_NOTES.md` in deploy order. Never edit an existing migration.
- New env vars must be optional or fail closed, and be listed in `DEPLOY_NOTES.md`.

### 1.4 Money and trust
- The **server is the source of truth** for every price, fee, discount and total. The client sends identifiers only (`promoCode`, `merchantId`, item ids and options, address, `quoteId`). It never sends an amount the server trusts.
- Every new route is behind the default-deny hook. Public routes are added to the allowlist explicitly, validated with zod, rate limited, and covered by the route-table security test. Ownership checks return 404 for other people's resources.
- Never show a discount, banner, rating, ETA or price that is not backed by a server record. Delete fake data. Hide an element when its data is missing.
- No hard-coded coordinates or city names in app, backend logic or admin code. Geocode real addresses; fallback text is "Your area". (Test fixtures and seed scripts may contain coordinates.)

### 1.5 Stability and performance budget (user priority: "most stable, never stuck")
- Every network call has a timeout (default 15 s, 4 s for background resume work) via `AbortController`. Retry only idempotent GETs, with exponential backoff and jitter, max 3 tries.
- No timer, polling interval, WebSocket, location watcher or animation may keep running when the screen is blurred or the app is in the background, unless an active ride or order needs it.
- Lists use virtualization, stable keys and memoized rows. Images use sized sources and caching. No `console.log` in production code paths; never log tokens, phone numbers or URLs with secrets.
- Add a dev-only JS thread watchdog that logs when the JS thread is blocked more than 500 ms.
- Each screen has its own error boundary so one crash never blanks the app.
- Cold start budget: first meaningful screen without waiting for any network call that can fail. Config and promo fetches never block rendering.

### 1.6 Tests (required for money and state logic)
Use the test runner that `backend/test` and the app already use. Required: pricing, promo validation and redemption (including concurrency), the app lifecycle reducer, upload validation, the save hook, route-table security. Gates for every task: `npx tsc --noEmit -p tsconfig.json`, `cd backend && npx tsc --noEmit`, `node --check admin-web/app.js`, the new tests, and the existing tests (report failing ones with the reason; do not hide them).

### 1.7 Quality bar
Follow `DESIGN_SPEC.md` and `design-reference/`: Inter, one hero per screen, no card inside a card, no icon inside a tinted square, no gradients or glow, no shadows on cards, no emoji, Ionicons outline only. All user text through i18n in en, ru, hy, fr. Every screen implements loading, empty, error, offline and dark mode. Armenian and Russian text is longer than English: nothing clips or truncates.

---

## 2. WHAT ALREADY EXISTS (extend, never duplicate)

- Backend: default-deny preHandler with allowlist; `isGuest` claims; `GUEST_NOT_ALLOWED` on order creation; route-table security test; `savedAddresses` route; `POST /auth/deactivate`; Apple token encryption (`appleTokens.ts`, AES-256-GCM pattern).
- Public `GET /v1/app/config` and `GET /v1/promotions/active`; banners from `CampaignBanner` through `listActiveCampaignBanners()`; promo lists are empty so the client falls back to hard-coded "launch promos" (to be removed).
- Partner suite: `MerchantStaff`, `PartnerLedgerEntry`, `PayoutRequest`, `MerchantPromotion` (CRUD and sponsored toggle), `PartnerSupportTicket`, `MerchantProfile.storeSettings`, reviews, finance statement, driver demand zones and dispatch preferences.
- Food quote: `POST /v1/food/orders/quote` returns delivery fee, surge, service fee, welcome discount, coins; the client (`services/foodOrders.ts`, `getFoodCheckoutQuote`) validates that the total equals the components and caps surge at 2.2. Keep both sides in sync when changing the quote.
- OPS modules already exist (21): Verification, Partners and users, Live operations, Live maps, System health, Support and disputes, Geofence and surge, Promotions, Sub-fleets, Finance ledger, Staff, Remote config, Audit log, Celebrations, Offices, Workers, Announcements (with AI generator, banner table, campaign form), Legal and KYC, Doc compliance, Orders and rides, Fleets.
- Apps: customer Home has a service grid then Recent. Home polls `getCustomerOrders` every 10 s. Auth state comes from `services/authState.ts`. Render build was fixed (`backend/tsconfig.json noEmit false`). Pending migrations are listed in `DEPLOY_NOTES.md`.

---

## 3. TO-DO LIST (copy to MASTER_TODO.md)

- [ ] T0  Map, duplicate scan, baseline (read-only)
- [ ] T1  One pricing engine (Glovo-style zones) for delivery, ride, moped, cargo; fix the delivery-pricing 404
- [ ] T2  Stability: background freeze, timeouts, polling, watchdog (both apps)
- [ ] T3  Category tiles done properly (Food, Markets, Pharmacy, Shops)
- [ ] T4  Promos, ads and sponsored placement: one backend engine
- [ ] T5  Consumer carousels (Home, Food, Markets) and working discounts
- [ ] T6  OPS Announcements upgrade (edit, delete, upload, zones, preview, safeguards)
- [ ] T7  Merchant onboarding order (Business and OPS walk-in)
- [ ] T8  "Saved / Done" hook across Vonix Business
- [ ] T9  Legal info and private fields (encrypted Owner ID, TIN, public legal sheet)
- [ ] T10a OPS foundation: security, shared table component, RBAC
- [ ] T10b OPS Overview dashboard and alert center
- [ ] T10c OPS global search and quick actions
- [ ] T10d OPS Live operations and maps tools
- [ ] T10e OPS Zones, surge and pricing editor with dry-run
- [ ] T10f OPS Finance and payouts
- [ ] T10g OPS Support, compliance, remote config history
- [ ] T11  Final QA, deploy notes, manual checklist

---

## 4. TASK SPECS

### T0 Map, duplicate scan, baseline (read-only)
Write `MAP.md` and `SERVICE_REGISTRY.md` listing exact files, models and routes for: delivery pricing screen in Business and the URL it calls (is it registered, allowlisted, role-guarded?); ride zone pricing, nearest-branch and courier dispatch; the food quote computation; cart free-delivery threshold; `CampaignBanner`, `MerchantPromotion`, promo-code validation, and every hard-coded "launch promo" in the client; the app boot gate, `authState.ts`, AppState, WebSocket and location handlers in both apps; Business onboarding and KYC files and the OPS partner creation form; catalog and store save handlers; OPS Announcements and the R2 upload endpoint; `app/store/[id].tsx`; the OPS table, modal and fetch helpers in `admin-web/app.js`.
Also write `DUPLICATES.md` (parallel implementations you found) and record a baseline: which tests and type checks fail BEFORE any change. Do not edit code in T0.

### T1 One pricing engine (Glovo-style)
**1. Diagnose first.** Is the delivery-pricing route in source? Registered in `server.ts`? Allowlisted or role-guarded correctly? Deployed? Write the finding in `MAP.md`. If it exists but was never deployed, do not create a second route; record "deploy needed" in `MANUAL_STEPS.md`.
**2. One module.** Find the existing pricing code first. Refactor into one server module exposing `quoteDelivery`, `quoteRide`, `quoteMoped`, `quoteCargo`. Every route (quote, order creation, ride request, Business pricing screen, OPS dry-run) calls only this module.
**3. Data (extend existing tables, add only what is missing).**
- Platform `PricingZone`: id, name, polygon, `surgeMultiplier`, `active`, schedule (optional).
- Merchant `DeliveryConfig`: rings `[{maxKm, feeAmd}]` measured from the nearest branch, `baseFeeAmd`, `perKmAmd` beyond the last ring, `maxRadiusKm`, `minOrderAmd`, `smallOrderFeeAmd`, `freeDeliveryThresholdAmd`, `courierRadiusKm`.
- Platform settings (remote config): service fee percent with min and max AMD, rounding step (default 50 AMD), detour factor, surge cap (must stay at or below 2.2 unless the client validator is changed too; share ONE constant).
**4. Formula for food, market, pharmacy and shop delivery.**
```
branch      = nearest OPEN branch with delivery enabled, by road distance, within maxRadiusKm (tie-break by lower load)
distanceKm  = road distance(branch, customer address)          // routing service, 3 s timeout, fallback haversine x detourFactor
ringFee     = fee of the first ring with maxKm >= distanceKm, else baseFee + perKm x (distanceKm - lastRing.maxKm)
surge       = min(zone.surge x demand factor, cap)             // applies to ringFee only, never to items or service fee
deliveryFee = round(ringFee x surge, step)  -> 0 if subtotal >= freeDeliveryThreshold
smallOrder  = smallOrderFeeAmd if subtotal < minOrder (never blocks the order unless below hard minimum)
serviceFee  = clamp(percent x subtotal, min, max)
discount    = promo engine result (T4), never below 0, never above payable amount
total       = subtotal + deliveryFee + smallOrder + serviceFee - discount - coins
```
No branch in range returns `OUT_OF_AREA`. All branches closed returns `STORE_CLOSED`. Both map to localized messages.
**5. Quote object.** Returns `quoteId`, `expiresAt`, `lines[]` (`code`, `labelKey`, `amountAmd`), totals, `freeDeliveryThresholdAmd` (when set), selected `branchId`, `etaMinutes`. The quote is stored server-side keyed by `quoteId` and bound to the user. Order creation verifies the quote (owner, not expired, items and address unchanged) and recomputes. A client-sent amount is ignored; a mismatch returns `QUOTE_MISMATCH`.
**6. Rides, moped and cargo.** Same zone and surge sources. Ride: `max(minFare, base + perKm x km + perMin x min) x surge`, waiting and cancellation fees, deterministic (same inputs give same fare), fare locked by quote with expiry, server recompute at request creation; reject client `fareAmd` mismatch (this was the CRITICAL audit finding). Moped: distance rings plus parcel size. Cargo: vehicle class base plus per km plus helpers plus waiting. Do not rewrite working ride code; route it through the single module and keep behavior unless a rule above is violated.
**7. Client.** `CartScreen` takes the free-delivery threshold from the quote; hide the progress bar when absent (remove the hard-coded 6000). `CheckoutScreen` renders the breakdown from `quote.lines` through i18n keys. Extend `getFoodCheckoutQuote` validation to include discount lines; do not weaken it.
**8. Screens.** The Business Delivery Pricing screen and the OPS Geofence module read and write the same tables. The Business screen shows an example price per ring.
**9. Tests.** Ring boundary exactly at `maxKm`; beyond last ring; nearest open branch selection; closed branch skipped; out of area; surge cap; rounding; free-delivery threshold; small-order fee; service fee clamp; routing timeout fallback; ride determinism and monotonic increase with distance; quote ownership and expiry; mismatch rejection.
**Done when:** the Business pricing screen loads and saves without 404, a quote at three different distances gives three explainable prices, and no client amount is trusted anywhere.

### T2 Stability (both apps)
- `bootReady` becomes true once per process. AppState `background -> active` must never show the full-screen splash or set auth back to `loading`. (Check `services/authState.ts` first; it is the likely cause.)
- Resume work runs in the background behind `Promise.race` with a hard 4 s timeout: session refresh, health check, config refetch. A timeout or network error keeps the session and retries silently. Only a definitive 401 on refresh signs the user out.
- Pause WebSocket and heartbeats on background; reconnect on active with jittered backoff. Stop location watchers on background unless an active ride or order needs them. Pause the Home 10 s order polling when the screen is blurred or the app is backgrounded; resume with one immediate fetch on focus.
- Extract a pure reducer `appLifecycle(state, event)` and unit test it: cold start, background to active stays ready, refresh timeout stays ready, 401 goes to signedOut, rapid background/active toggling (10x), token expiring while backgrounded, offline then online.
- Add the dev-only JS thread watchdog and a per-screen error boundary where missing. Audit the top 10 screens for state updates after unmount and unbounded effects; fix what you find.
- Apply to Vonix and Vonix Business. Do not change the Part A auth guard logic.
**Done when:** the lifecycle tests pass and `MANUAL_STEPS.md` contains a 10-minute background test script for both apps.

### T3 Category tiles done properly (Food, Markets, Pharmacy, Shops)
Categories stay data-driven (only categories that have stores). Change size and layout only:

| Property | Value |
|---|---|
| Rail | one horizontal `FlatList`, `snapToInterval`, side padding 16, gap 8 |
| Tile | width 76, total height 88 (art area 52, label area 36), no background fill, no border |
| Art | 44 px contain, existing assets, never stretched |
| Label | 12/16 medium, centered, up to 2 lines, never an ellipsis on a category name, scales with system font up to 1.2x |
| Selected | label turns Vonix blue, 2 px blue underline under the tile; "All" is first |
| Markets hub | the same rail on top; below it, a 3-column grid of the same tile (not tall squares) only when a hub grid is needed |
| States | skeleton with the same size, long RU and HY names wrap to 2 lines without breaking the row, stores appear above the fold on a 6.1 inch screen |

Check the longest real names ("Fruits and Vegetables", their RU and HY versions) fit.
**Done when:** Food and Markets share one `CategoryRail` component, stores are visible without scrolling, and a screenshot checklist is in `QA_CHECKLIST.md`.

### T4 Promos, ads and sponsored placement: one backend engine
**Placements** (the "ad zones"): `HOME_BELOW_SERVICES` (directly below the service grid, above Recent), `FOOD_HEADER`, `MARKET_HEADER`, `PHARMACY_HEADER`, `SHOPS_HEADER`, `POPUP`, `SPONSORED_FOOD_TOP`, `SPONSORED_MARKET_TOP`. Carousel placements: max 4 live slots, rotation interval 4500 ms (remote config). Sponsored placements: 1 slot per list per zone.
**1. Campaign** (extend `CampaignBanner`, add only missing fields): placement, priority, `startsAt`, `endsAt`, status (`draft|live|paused|expired`), `merchantId?`, `promoCodeId?`, `ctaRoute` (from an allowed list), `targetZoneId?` (null = all areas), `frequencyCap`, per-language copy (en, ru, hy, fr; fall back to en), `imageUrl`, `createdBy`.
**2. Promo codes** (extend `MerchantPromotion` or the existing table; no third table): code unique and upper-cased; type `PERCENT|FIXED|FREE_DELIVERY`; value; `maxDiscountAmd`; `minOrderAmd`; verticals; `merchantId?` (null = global); schedule; `usageLimitTotal`; `usageLimitPerUser`; `stackable` (default false); active.
**3. Serving.** `GET /v1/promotions/active?placement=&lang=&lat=&lng=` returns up to 4 live campaigns for that placement, ordered by priority, filtered by schedule and by zone (point in polygon from the delivery address or GPS; never by IP), `Cache-Control: max-age=60`. Update `/v1/app/config` to match. Remove the client "launch promos" fallback: an empty list renders nothing.
**4. Tracking.** `POST /v1/promotions/:id/impression` and `/click`: allowlisted for guests, zod validated, rate limited per device and IP, deduplicated per device per day, aggregated in a daily counter table (impressions, clicks, orders attributed).
**5. One validation function** used by BOTH the quote and order creation. It checks active, dates, vertical, merchant, minimum order, per-user limit, total limit, stacking, cap. The quote accepts `promoCode` and returns `promoDiscountAmd` or a machine-readable `reason` (`EXPIRED`, `NOT_STARTED`, `MIN_ORDER`, `WRONG_VERTICAL`, `USED_UP`, `NOT_STACKABLE`, `UNKNOWN`). Order creation re-validates and records the redemption in the same DB transaction with an atomic conditional update or unique constraint, so two simultaneous orders cannot exceed a limit.
**6. Sponsored ranking.** `rankStores(list, ctx)`: sponsored merchant first only if it has a live campaign for that placement, is currently open, and matches the current filter and category; otherwise skip it (never pin a closed or filtered-out store). Then normal ranking (open first, distance, rating). One sponsored store per list; response carries `sponsored: true`; the client must show the "Sponsored" label.
**7. Tests.** Percent, fixed and free-delivery math; caps; minimum order; expired; not started; wrong vertical; per-user limit; total limit; concurrent redemption (two parallel orders on the last use); stacking refusal; zone and schedule filtering; max 4 returned; sponsored skipped when closed; impression dedupe.
**Done when:** a valid code reduces the real total in the quote and the created order, an invalid code returns a reason, and the DB shows exactly one redemption per order.

### T5 Consumer carousels and working discounts
Extend the existing `CampaignBanner` component; do not create another.
- Home: directly below the service grid and directly above Recent. Food and Markets (and Pharmacy, Shops if they have a header): top of the screen.
- Up to 4 cards, auto-rotate every 4.5 s (from config), horizontal swipe, pagination dots, pause while touched, pause when the screen is blurred or the app is in background, respect reduce motion. Render nothing when the list is empty or loading failed (no skeleton flash).
- Card: advertiser image 16:7, radius 16; without an image, a flat token-colored card with title, subtitle and a promo-code chip. No gradients.
- Tap: record the click, navigate to the validated `ctaRoute` (store, category, list), and if the campaign has a code, store it as the pending code in the cart state (persist with the guest cart). Toast: "Code X will apply at checkout". Checkout sends the code to the quote; an invalid code shows the localized reason and is dropped.
- Impressions: once per campaign per session when at least 50% visible for 1 s.
- Store lists show the "Sponsored" label on the pinned merchant.
- Checkout: promo field shows the applied discount as a line from `quote.lines` and the reason text on failure.
**Done when:** creating a campaign in OPS (T6) makes it appear in the app within about 60 seconds in the right slot, tapping it applies the code, and the total drops.

### T6 OPS Announcements upgrade (`admin-web/`)
- **Edit** and **Delete** buttons on every campaign row; the editor is prefilled with all fields (placement, priority, sponsored merchant picker by name, copy in four languages, discount type and promo code, schedule, CTA route dropdown (allowed routes only), target zone (default "All areas", real zones), frequency cap, image).
- **File upload** next to BANNER IMAGE URL (`<input type="file" accept="image/*">`) using the existing R2 endpoint: authenticated, role checked, real type verified by magic bytes (jpeg, png, webp), max 5 MB, random object name, public URL filled in, with preview.
- **Placements panel** ("ad zones"): for each placement show slots used (for example 3/4), the live campaigns in order, and a phone-sized **live preview** that renders the card the way the app does. Warn when a 5th campaign would be hidden behind priority.
- **Safeguards:** a campaign cannot go live unless image, copy (at least en), valid CTA, valid dates and an existing merchant (when sponsored) are all valid. Status badge: Live, Scheduled, Paused, Expired, Needs fix. Show impressions, clicks, CTR and orders per campaign. UI note: "Changes reach the app within about 60 seconds".
- **Security:** never use `innerHTML` for campaign or merchant text (use `textContent` or escape). Every mutation writes an audit row with a diff.
- Keep the existing AI generator and "Use this creative" button working. Merge duplicated concepts between the Promotions (08) and Announcements (17) modules: both manage the same promo-code table; link them, do not fork them.
**Done when:** `node --check admin-web/app.js` passes, upload rejects a fake image, and a paused campaign disappears from the app within 60 seconds.

### T7 Merchant onboarding (Vonix Business and OPS walk-in)
Order enforced by the SERVER: Step 1 account verified. Step 2 organization: name, category (Restaurant, Grocery or Market, Pharmacy, Shop plus Shop Activity, Beauty), main address geocoded and saved. Step 3 KYC documents and selfie attached to that organization. The KYC endpoint rejects with a clear error if no organization exists or step 2 is incomplete (store `onboardingStep`), so skipping steps by calling the API is impossible. Reuse the existing onboarding files.
OPS walk-in partner creation captures the same: category (and Shop Activity), organization name, geocoded address, owner name, phone, email, optional Owner ID and TIN, optional "Continue with Phone" link for KYC capture; multi-branch addresses supported; everything persists to PostgreSQL.
**Done when:** a direct API call to the KYC step without an organization returns an error, and an OPS-created organization appears with all fields.

### T8 "Saved / Done" hook across Vonix Business
Create ONE shared hook (for example `useSaveAction`) and ONE Saved dialog. Flow: lock the button, send to the server, wait for success, refresh state from the response, then show "Saved" with a "Done" button. On failure: error with Retry, keep the form. Offline: "No connection. Not saved." and never claim success. Ignore double taps. Apply to: owner profile, organization profile, branch addresses, catalog categories, items and products, delivery pricing, store settings. Test the hook: success, failure, offline, double tap.

### T9 Legal info and private fields
- Owner ID and personal fields: encrypted at rest (AES-256-GCM, same pattern as `appleTokens.ts`, dedicated `PII_ENCRYPTION_KEY`, fail closed if missing), shown masked in OPS (last 3 characters) with a reveal action that writes an access-log row. Only authorized OPS roles. Never returned by any consumer or merchant API.
- TIN: digits only; the normal length is 8, so a mismatch is a warning, not a block, until the owner confirms. Editable by OPS.
- Consumer sheet "Organization and Legal Info" in `app/store/[id].tsx`, opened from the store header: organization name and category, full address and active branches, tappable business phone and email, TIN, and owner or operator name ONLY when OPS enabled the per-merchant public-legal-info flag. The server returns only allowed fields in a `legalInfo` object. ID photos never leave OPS.

### T10 OPS platform upgrade (VONIX OPS must be a real operations tool)
Common rules for T10a to T10g: extend `admin-web/app.js` and existing backend routes. Build ONE shared table component (server pagination, sort, filters, URL state, empty, loading, error, CSV export) and reuse it everywhere. Every mutation: RBAC check on the server, confirmation for destructive actions, audit row. Every view works on desktop and tablet, keyboard accessible.
- **T10a Foundation.** Escape all rendered text (find and fix the `innerHTML` uses). Add a Content-Security-Policy header for the admin page. Move the session from `localStorage` to an HttpOnly, Secure, SameSite cookie if the backend allows it (record the change and fallback in `DEPLOY_NOTES.md`). Enforce 2FA for privileged roles, login rate limit, idle timeout. Server-side RBAC matrix per route (Super Admin, Ops Manager, KYC Reviewer, Support Agent, Finance).
- **T10b Overview dashboard** (new first module, from real queries): orders and rides today, GMV in AMD, active drivers and couriers, cancellation rate, average ETA, open tickets, pending KYC, expiring documents. Time range selector, auto refresh every 30 s (pause when the tab is hidden). **Alert center:** orders stuck over X minutes, unassigned over Y minutes, payment failures, error rate spike, KYC queue over N, services unhealthy. Each alert links to the filtered view.
- **T10c Global search** (Ctrl or Cmd + K): order number, phone, name, organization, TIN (masked), driver plate. Results grouped; quick actions (open, suspend, refund) respect RBAC.
- **T10d Live operations and maps:** live updates through the existing SSE stream; order inspector with timeline, contacts (masked phone), items and quote breakdown; reassign courier or driver, cancel with reason codes and refund, internal notes, ping merchant or courier; SLA timers colored by age; marker clustering on the map; filters by zone and service.
- **T10e Zones, surge and pricing editor:** draw or edit zone polygons and rings on the map (reuse the map library already in `admin-web`), surge per zone and service with schedule, version history and rollback, and a **dry-run calculator**: choose a merchant and two addresses, see the full price breakdown from the real pricing module (T1). Changes are audited.
- **T10f Finance:** ledger filters by entity and type, reconciliation view (orders vs ledger), payout batches with approval (two people above a configurable amount), manual adjustments with mandatory reason, CSV export, nothing editable after payout closes.
- **T10g Support, compliance, config:** support tickets with SLA timers, assignment, canned replies, link to the order; document-expiry job that warns at 30 and 7 days and suspends at expiry with a reinstatement path; **Remote config** with schema validation, change history (who, when, old and new value), one-click rollback.
**Done when (each sub-task):** feature works against real data, empty and error states exist, audit rows are written, `node --check admin-web/app.js` passes.

### T11 Final QA and handover
- Update `DEPLOY_NOTES.md`: migrations in exact order, new env vars, new routes and allowlist entries, the Render start command check (`backend/dist/server.js`), smoke-test curls (including one public route without a token), rollback steps.
- Write `QA_CHECKLIST.md` for the human (device steps): campaign created in OPS appears within 60 s in the right slot; edit; pause; expire; sponsored merchant first and skipped when closed; promo code lowers the real total in quote and order; invalid code message; delivery price at three distances; out-of-area message; resume from background 10 times in both apps without freezing; every Business save shows "Saved" only after the server confirms; category tiles on Food and Markets show stores above the fold in en, ru and hy.
- Run all gates and the full test suite. List every failing test with the reason. Update `DUPLICATES.md`.
- Do not merge or push. The human reviews and deploys.
