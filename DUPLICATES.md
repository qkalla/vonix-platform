# Vonix Duplicates

Baseline duplicate scan for the master tasks:

1. **Pricing**: `backend/src/pricing.ts` and `backend/src/merchantDeliveryPricing.ts` both contain pricing/ring logic. T1 will route through one engine.
2. **Campaign banners**: `components/CampaignBanner.tsx`, `components/home/PromoCarousel.tsx`, and `components/commerce/AnnouncementBannerStrip.tsx` serve distinct placements but share announcement behavior. T4/T5 will route behavior through existing announcement and campaign components.
3. **Promo concepts**: OPS contains separate Promotions and Announcements UI concepts backed by existing promotion/campaign routes. T6 will link rather than fork them.
4. **Category rails**: multiple local category rails exist in Food and Markets. T3 will extract the shared existing implementation.
5. **Merchant save handlers**: organization, branch, catalog and product saves are spread across `PartnerDashboardDetail.tsx` and `RestaurantMenuManager.tsx`. T8 will add one shared save hook without rewriting unrelated flows.

---

## Session report — Uber UI transplant verification & token conflict

Verified the committed Uber & Uber Eats transplant (`88c5f6f`, `bb78f00`, `6629b70f`).
**No new duplicates were created** — those three commits touched only `app/`,
`components/` and `constants/`, with no `*New` / `*Uber` / `*V2` files, and the
spec's layout primitives were extended in place (`VehicleOptionCard` compact
variant, `InteractiveSheet`, `StoreCard`, `ServicesGrid`, `PromoCarousel`,
`CampaignBanner`). Forbidden directories (`backend/`, `admin-web/`, `services/`,
`store/`, `ios-business/`, `assets/3d/`) untouched by UI work.

### OPEN CONFLICT — brand blue `#0066FF` vs `#0057FF` (needs owner decision)
- The Uber-transplant commit `88c5f6f` changed `constants/tokens.ts`
  `BRAND_BLUE` from `#0066FF` to `#0057FF`, and changed the light canvas to
  `#F6F7F9` and dark canvas to `#0A0D12`.
- `PROJECT_RULES.md` protects Electric Blue `#0066FF`, Pure White `#FFFFFF`,
  Cool Surface `#F3F6FA`, Dark Surface `#0B0B0F` as the Vonix fingerprint.
- `components/__tests__/tokensAndUi.test.ts` asserts `#0066FF`, `#FFFFFF` and
  `#0B0B0F`, so it now fails.
- `constants/tokens.ts` is the app's single source of truth for colour and is
  shared by consumer UI, Business UI and OPS-adjacent themes; changing it is a
  brand decision, not a UI refactor. Held for explicit owner direction rather
  than silently reverting a shipped change or rewriting a passing-to-failing
  test.

### Test baseline (measured this session)
- App tsc: 0 errors. Backend tsc: 0 errors. `node --check admin-web/app.js`: pass.
- Jest: 45/53 suites, 228/240 tests pass. The 12 failures classify as:
  1. **Native-module env (5 suites)** — `@react-native-firebase` / native modules
     not registered under Node. Pre-existing environment limitation.
  2. **Removed bundled fallback (8 tests, `foodOrders.test.ts`)** — T-marked work
     intentionally deleted `bundled_catalog`; these tests still assert the
     bundled catalogue and a legacy quote contract (no `quoteId` / `expiresAt` /
     `lines`). They need updating to the current single-quote contract.
  3. **Token test (2 tests, `tokensAndUi.test.ts`)** — caused by the open brand
     conflict above.
