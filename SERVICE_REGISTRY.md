# Vonix Service Registry

- Pricing: `backend/src/pricing.ts` is the production pricing owner. `backend/src/merchantDeliveryPricing.ts` is an existing delivery-zone helper and must be merged into the pricing owner.
- Food quote client: `services/foodOrders.ts`
- Restaurant/merchant API client: `services/restaurant.ts`
- Auth/lifecycle: `services/authState.ts`, `store/store.ts`, `services/startup.ts`
- Location: `hooks/useLiveOrigin.ts`, `services/locationSearch.ts`
- Catalog: `backend/src/catalogCache.ts`, `backend/src/routes/merchants.ts`, `backend/src/routes/storefront.ts`
- Campaign feed: `services/announcements.ts`, `backend/src/routes/appPublic.ts`
- Campaign CRUD: `backend/src/routes/adminEnterpriseOps.ts`
- Campaign UI: `components/CampaignBanner.tsx`, `components/home/PromoCarousel.tsx`, `admin-web/app.js`
- Category rail: no shared `CategoryRail` exists yet; T3 must extract one existing rail rather than add a duplicate.
- Saved hook: no shared `useSaveAction` exists yet; T8 must add one shared hook and Saved dialog.
