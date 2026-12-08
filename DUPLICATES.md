# Vonix Duplicates

Baseline duplicate scan for the master tasks:

1. **Pricing**: `backend/src/pricing.ts` and `backend/src/merchantDeliveryPricing.ts` both contain pricing/ring logic. T1 will route through one engine.
2. **Campaign banners**: `components/CampaignBanner.tsx`, `components/home/PromoCarousel.tsx`, and `components/commerce/AnnouncementBannerStrip.tsx` serve distinct placements but share announcement behavior. T4/T5 will route behavior through existing announcement and campaign components.
3. **Promo concepts**: OPS contains separate Promotions and Announcements UI concepts backed by existing promotion/campaign routes. T6 will link rather than fork them.
4. **Category rails**: multiple local category rails exist in Food and Markets. T3 will extract the shared existing implementation.
5. **Merchant save handlers**: organization, branch, catalog and product saves are spread across `PartnerDashboardDetail.tsx` and `RestaurantMenuManager.tsx`. T8 will add one shared save hook without rewriting unrelated flows.
