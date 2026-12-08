# Vonix T0 Codebase Map

## Branch and baseline

- Branch: `ui-redesign`
- Baseline customer typecheck: failing in `services/foodOrders.ts` and `app/store/[id].tsx`
- Baseline backend typecheck: failing in `src/merchantDeliveryPricing.ts`, campaign zone route fields, and public campaign merchant relations
- Baseline admin syntax check: passing

## Delivery pricing and routing

- Pricing implementation: `backend/src/pricing.ts`
- Merchant/delivery zone helper: `backend/src/merchantDeliveryPricing.ts`
- Food quote: `backend/src/routes/foodOrders.ts`, `POST /v1/food/orders/quote`
- Existing cart/quote client: `services/foodOrders.ts`, `getFoodCheckoutQuote`
- Merchant pricing UI: `components/PartnerDashboardDetail.tsx`
- OPS zone/surge UI: `admin-web/app.js`
- Nearest branch/catalog logic: `backend/src/branchOperations.ts`, `backend/src/routes/storefront.ts`
- Ride, moped and cargo pricing: `backend/src/pricing.ts`, `backend/src/routes/rides.ts`, `backend/src/routes/orders.ts`

## Business onboarding and catalog

- Onboarding: `components/RestaurantBusinessOnboarding.tsx`
- Partner dashboard/profile: `components/PartnerDashboardDetail.tsx`
- Menu/catalog manager: `components/RestaurantMenuManager.tsx`
- Restaurant API client: `services/restaurant.ts`
- Self-service routes: `backend/src/routes/merchants.ts`
- Merchant registration: `POST /v1/merchants/profile`
- KYC: `POST /v1/merchants/verification/submit`
- Organization update: `PATCH /v1/merchants/me/organization`
- Branch CRUD: `/v1/merchants/me/branches`
- Category CRUD: `/v1/merchants/me/categories`
- Product CRUD: `/v1/merchants/me/products`

## Partner legal fields

- Merchant schema fields: `backend/prisma/schema.prisma`, `MerchantProfile.taxRegistrationNumber`, `MerchantProfile.storeSettings`
- Merchant public verification fields: `backend/src/routes/merchants.ts`
- OPS profile reads/writes: `backend/src/routes/adminPartners.ts`
- OPS UI: `admin-web/app.js`
- Consumer legal sheet: `app/store/[id].tsx`
- Public storefront route: `backend/src/routes/storefront.ts`

## Campaigns and media

- Campaign model: `backend/prisma/schema.prisma`, `CampaignBanner`
- Public promo feed: `backend/src/routes/appPublic.ts`, `GET /v1/app/announcements`
- Campaign mutations: `backend/src/routes/adminEnterpriseOps.ts`
- Existing R2 upload route: `/v1/ops/promotions/upload-image`
- Client announcement engine: `services/announcements.ts`
- Existing campaign banner: `components/CampaignBanner.tsx`
- Carousel: `components/home/PromoCarousel.tsx`
- OPS UI: `admin-web/app.js`, Announcements and Promotions modules

## App lifecycle

- Customer startup: `services/startup.ts`
- Business/customer auth: `services/authState.ts`
- Customer home polling: `app/(tabs)/index.tsx`
- Storefront: `app/store/[id].tsx`
- Background/realtime: `hooks/useLiveOrigin.ts`, `store/`, `services/announcements.ts`
