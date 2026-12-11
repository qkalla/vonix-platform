import {
  formatYerevanTime,
  storeAvailability,
} from "../storeHours.js";
import { CatalogCategory, Prisma } from "@prisma/client";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { getMerchantCatalog, storefrontListVersionKey } from "../catalogCache.js";
import { redis } from "../redis.js";
import { prisma } from "../db.js";
import { merchantIdSchema } from "../entityIds.js";
import { ApiError } from "../errors.js";
import {
  branchItemAvailable,
  branchOpenNow,
  selectFulfillmentBranch,
} from "../branchOperations.js";
import { decryptPII } from "../fieldCrypto.js";
import {
  branchDeliversToPoint,
  formatOpensAtLocal,
} from "../merchantDeliveryPricing.js";

const languageQuery = z.object({
  languageCode: z.enum(["en", "hy", "ru", "fr"]).default("en"),
  lat: z.coerce.number().finite().min(-90).max(90).optional(),
  lng: z.coerce.number().finite().min(-180).max(180).optional(),
}).strict().refine(
  ({ lat, lng }) => (lat === undefined) === (lng === undefined),
  "Both latitude and longitude are required together.",
);
function localizedCatalogName(
  i18n: unknown,
  fallback: string,
  languageCode: string,
): string {
  if (i18n && typeof i18n === "object" && !Array.isArray(i18n)) {
    const names = (i18n as { name?: Record<string, unknown> }).name;
    if (names && typeof names === "object") {
      const preferred = names[languageCode];
      if (typeof preferred === "string" && preferred.trim()) {
        return preferred.trim();
      }
      for (const lang of ["en", "hy", "ru", "fr"]) {
        const value = names[lang];
        if (typeof value === "string" && value.trim()) return value.trim();
      }
    }
  }
  return fallback;
}

const merchantParams = z.object({ merchantId: merchantIdSchema }).strict();
function estimatedDeliveryMinutes(distanceMeters: number): number {
  const ridingMinutes = (distanceMeters / 1000 / 18) * 60;
  return Math.min(75, Math.max(20, Math.ceil(15 + ridingMinutes)));
}

const FOOD_RETAIL_NAME =
  /(sweet|cand(y|ies)|chocolate|confection|cookie|candy shop|baklav|сладост|шоколад|кондитер|քաղցր)/i;

function isFoodRetailShop(businessName: string): boolean {
  return FOOD_RETAIL_NAME.test(businessName);
}

function campaignTargetsMerchant(
  service: string | null,
  merchant: Pick<MerchantRow, "category" | "businessName">,
): boolean {
  if (!service || service === "ALL") return true;
  const merchantService =
    merchant.category === CatalogCategory.FOOD
      ? "RESTAURANT"
      : merchant.category === CatalogCategory.GROCERY ||
          (merchant.category === CatalogCategory.SHOP &&
            isFoodRetailShop(merchant.businessName))
        ? "GROCERY"
        : merchant.category;
  return service === merchantService;
}

function publicStoreCategory(category: CatalogCategory, businessName: string) {
  if (category === CatalogCategory.FOOD) {
    return { category: "restaurant" as const };
  }
  if (category === CatalogCategory.GROCERY) {
    return { category: "grocery" as const };
  }
  if (category === CatalogCategory.SHOP && isFoodRetailShop(businessName)) {
    return { category: "grocery" as const };
  }
  const retailCategory =
    category === CatalogCategory.PHARMACY
      ? "pharmacy"
      : category === CatalogCategory.BEAUTY
        ? "beauty"
        : "shop";
  return { category: "grocery" as const, retailCategory };
}

type CoordinateValue = number | string | { toNumber(): number };

type MerchantRow = {
  id: string;
  userId: string;
  businessName: string;
  category: CatalogCategory;
  address: string;
  latitude: CoordinateValue;
  longitude: CoordinateValue;
  isSponsored: boolean;
  isPinned: boolean;
  pinRank: number | null;
  pinnedUntil: Date | null;
  featuredRank: number | null;
  priorityScore: number;
  imageUrl: string | null;
  acceptsOrders: boolean;
  storeSettings: Prisma.JsonValue;
  user: {
    firstName: string;
    lastName: string;
    phone: string | null;
  };
  branches: {
    id: string | null;
    name: string;
    address: string;
    latitude: CoordinateValue;
    longitude: CoordinateValue;
    district?: string | null;
    operatingHours?: Prisma.JsonValue | null;
    openStatus?: string | null;
    itemAvailability?: Prisma.JsonValue | null;
    deliveryRadiusKm?: CoordinateValue | null;
    deliveryZonePolygon?: Prisma.JsonValue | null;
  }[];
};

const merchantSelect = {
  id: true,
  userId: true,
  businessName: true,
  category: true,
  address: true,
  latitude: true,
  longitude: true,
  isSponsored: true,
  isPinned: true,
  pinRank: true,
  pinnedUntil: true,
  featuredRank: true,
  priorityScore: true,
  imageUrl: true,
  acceptsOrders: true,
  storeSettings: true,
  user: {
    select: { firstName: true, lastName: true, phone: true },
  },
  branches: {
    where: { isActive: true },
    select: {
      id: true,
      name: true,
      address: true,
      latitude: true,
      longitude: true,
      district: true,
      operatingHours: true,
      openStatus: true,
      itemAvailability: true,
      deliveryRadiusKm: true,
      deliveryZonePolygon: true,
    },
  },
} as const;

type StoreRating = { average: number; count: number };

/**
 * Resolve the public town/region label for a merchant. The branch district
 * is the canonical source; when a merchant has no districted branch we fall
 * back to the primary address rather than emitting null so the client list
 * never drops a valid active store on a schema check.
 */
function resolveTownRegion(
  district: string | null | undefined,
  address: string,
): string {
  const trimmedDistrict = typeof district === "string" ? district.trim() : "";
  if (trimmedDistrict) return trimmedDistrict;
  const trimmedAddress = typeof address === "string" ? address.trim() : "";
  return trimmedAddress || "Armenia";
}

/**
 * One grouped aggregate for every merchant on the page — no N+1. Ratings are
 * derived from real customer reviews on the merchant owner's profile; an
 * unrated store reports 0 with a zero count, which the client renders as
 * "New" instead of a fabricated score.
 */
async function loadMerchantRatings(
  merchants: { id: string; userId: string }[],
): Promise<Map<string, StoreRating>> {
  const ratings = new Map<string, StoreRating>();
  if (!merchants.length) return ratings;
  const byUserId = new Map(merchants.map((merchant) => [merchant.userId, merchant.id]));
  const grouped = await prisma.review.groupBy({
    by: ["subjectId"],
    where: { subjectId: { in: [...byUserId.keys()] } },
    _avg: { rating: true },
    _count: { _all: true },
  });
  for (const row of grouped) {
    const merchantId = byUserId.get(row.subjectId);
    if (!merchantId) continue;
    const average = row._avg.rating;
    ratings.set(merchantId, {
      average:
        typeof average === "number" && Number.isFinite(average)
          ? Math.round(Math.min(5, Math.max(0, average)) * 10) / 10
          : 0,
      count: row._count._all,
    });
  }
  return ratings;
}

function toRestaurantPayload(
  merchant: MerchantRow,
  deliveryLocation: { lat: number; lng: number } | undefined,
  sponsoredCampaignId: string | null,
  rating: StoreRating = { average: 0, count: 0 },
) {
  const branchSelectionLocation =
    deliveryLocation ?? {
      lat: Number(merchant.latitude),
      lng: Number(merchant.longitude),
    };
  const candidates = [
    {
      id: null,
      name: merchant.businessName,
      address: merchant.address,
      latitude: merchant.latitude,
      longitude: merchant.longitude,
      district: null,
      operatingHours: null,
      openStatus: "open",
      itemAvailability: null,
    },
    ...merchant.branches,
  ];
  const { branch: nearestBranch, distanceKm, openNow: branchOpenNowFlag, opensAt: branchOpensAt, isFallback } =
    selectFulfillmentBranch(
      branchSelectionLocation,
      candidates,
      { acceptsOrders: merchant.acceptsOrders, storeSettings: merchant.storeSettings },
    );
  const distanceMeters = Math.round(distanceKm * 1_000 * 1.25);
  // Delivery-zone gate (shared with checkout quote): polygon if set, otherwise
  // radius. A store is only deliverable when it is in-zone AND open.
  const availabilityGate = storeAvailability({
    acceptsOrders: merchant.acceptsOrders,
    storeSettings: merchant.storeSettings,
  });
  const deliveryZoneForBranch = nearestBranch.id === null
    ? { latitude: nearestBranch.latitude, longitude: nearestBranch.longitude, deliveryRadiusKm: 5 }
    : {
        latitude: nearestBranch.latitude,
        longitude: nearestBranch.longitude,
        deliveryRadiusKm: (nearestBranch as { deliveryRadiusKm?: unknown }).deliveryRadiusKm as
          | number
          | string
          | { toNumber(): number }
          | null
          | undefined,
        deliveryZonePolygon: (nearestBranch as { deliveryZonePolygon?: unknown })
          .deliveryZonePolygon,
      };
  const deliversToAddress = deliveryLocation
    ? branchDeliversToPoint(deliveryZoneForBranch, deliveryLocation)
    : true;
  const deliveryBlockedReason: "OUT_OF_DELIVERY_ZONE" | "STORE_CLOSED" | null =
    !availabilityGate.openNow
      ? "STORE_CLOSED"
      : !deliversToAddress
        ? "OUT_OF_DELIVERY_ZONE"
        : null;
  const openAtRaw =
    (branchOpensAt as string | null | undefined) ?? availabilityGate.opensAt;
  const opensAtLocalFormatted = availabilityGate.openNow
    ? null
    : formatOpensAtLocal(openAtRaw);
  const storefrontSettings =
    merchant.storeSettings &&
    typeof merchant.storeSettings === "object" &&
    !Array.isArray(merchant.storeSettings)
      ? (merchant.storeSettings as Record<string, unknown>)
      : {};
  const publicOwnerName =
    storefrontSettings.publicLegalInfo === true
      ? (typeof storefrontSettings.ownerFullName === "string"
          ? storefrontSettings.ownerFullName.trim()
          : `${merchant.user.firstName} ${merchant.user.lastName}`.trim())
      : null;
  return {
    id: merchant.id,
    name: merchant.businessName,
    businessName: merchant.businessName,
    ownerName: publicOwnerName || null,
    phone: merchant.user.phone ?? null,
    lat: Number(merchant.latitude),
    lng: Number(merchant.longitude),
    town: resolveTownRegion(nearestBranch.district, merchant.address),
    region: resolveTownRegion(nearestBranch.district, merchant.address),
    address: deliveryLocation ? nearestBranch.address : merchant.address,
    rating: rating.average,
    ratingCount: rating.count,
    reviewCount: rating.count,
    deliversToAddress,
    deliveryBlockedReason,
    opensAtLocalFormatted,
    photoUrl: merchant.imageUrl ?? undefined,
    coverImageUrl: (() => {
      const settings =
        merchant.storeSettings &&
        typeof merchant.storeSettings === "object" &&
        !Array.isArray(merchant.storeSettings)
          ? (merchant.storeSettings as Record<string, unknown>)
          : {};
      const value = settings.coverImageUrl;
      return typeof value === "string" && value.startsWith("http")
        ? value
        : undefined;
    })(),
    isSponsored: merchant.isSponsored || sponsoredCampaignId !== null,
    isPinned:
      merchant.isPinned &&
      (merchant.pinnedUntil === null || merchant.pinnedUntil > new Date()),
    pinRank: merchant.pinRank,
    featuredRank: merchant.featuredRank,
    priorityScore: merchant.priorityScore,
    ...(sponsoredCampaignId ? { sponsoredCampaignId } : {}),
    ...(deliveryLocation ? { distanceMeters } : {}),
    ...(deliveryLocation
      ? {
          nearestBranch: {
            id: nearestBranch.id,
            name: nearestBranch.name,
            address: nearestBranch.address,
            district: nearestBranch.district ?? null,
            openNow: branchOpenNowFlag,
            opensAt: branchOpensAt,
            isFallback,
            location: {
              lat: Number(nearestBranch.latitude),
              lng: Number(nearestBranch.longitude),
            },
          },
        }
      : {}),
    fulfillingBranches: merchant.branches.map((branch) => {
      const open = branchOpenNow(branch, {
        acceptsOrders: merchant.acceptsOrders,
        storeSettings: merchant.storeSettings,
      });
      return {
        id: branch.id,
        name: branch.name,
        district: branch.district ?? null,
        openNow: open.openNow,
        opensAt: open.opensAt,
      };
    }),
    ...(deliveryLocation
      ? { deliveryMinutes: estimatedDeliveryMinutes(distanceMeters) }
      : {}),
    minimumOrderAmd: (() => {
      const settings =
        merchant.storeSettings &&
        typeof merchant.storeSettings === "object" &&
        !Array.isArray(merchant.storeSettings)
          ? (merchant.storeSettings as Record<string, unknown>)
          : {};
      const value = settings.minOrderAmd;
      return typeof value === "number" && Number.isFinite(value) && value > 0
        ? Math.round(value)
        : 0;
    })(),
    availability: (() => {
      const a = storeAvailability({
        acceptsOrders: merchant.acceptsOrders,
        storeSettings: merchant.storeSettings,
      });
      return {
        openNow: a.openNow,
        opensAt: a.opensAt,
        opensAtLabel: formatYerevanTime(a.opensAt),
        opensAtLocalFormatted: a.openNow
          ? null
          : formatOpensAtLocal(openAtRaw),
      };
    })(),
    ...publicStoreCategory(merchant.category, merchant.businessName),
  };
}

export function createStorefrontRoutes(): FastifyPluginAsync {
  return async (app) => {
    app.get("/restaurants/:merchantId/info", async (request) => {
      const { merchantId } = merchantParams.parse(request.params);
      const merchant = await prisma.merchantProfile.findFirst({
        where: { id: merchantId, isVerified: true, acceptsOrders: true },
        select: {
          id: true,
          businessName: true,
          category: true,
          address: true,
          taxRegistrationNumber: true,
          storeSettings: true,
          user: {
            select: { firstName: true, lastName: true, phone: true, email: true },
          },
          branches: {
            where: { isActive: true },
            orderBy: [{ name: "asc" }, { id: "asc" }],
            select: { id: true, name: true, address: true },
          },
        },
      });
      if (!merchant) {
        throw new ApiError(404, "MERCHANT_NOT_FOUND", "Store information is unavailable.");
      }
      const settings =
        merchant.storeSettings &&
        typeof merchant.storeSettings === "object" &&
        !Array.isArray(merchant.storeSettings)
          ? (merchant.storeSettings as Record<string, unknown>)
          : {};
      const text = (value: unknown) =>
        typeof value === "string" && value.trim() ? value.trim() : null;
      const ownerName =
        settings.publicLegalInfo === true
          ? (text(settings.ownerFullName) ??
            `${merchant.user.firstName} ${merchant.user.lastName}`.trim())
          : null;
      return {
        organization: {
          id: merchant.id,
          name: merchant.businessName,
          category: merchant.category,
          ownerName: ownerName || null,
          taxId: decryptPII(merchant.taxRegistrationNumber),
          address: merchant.address,
          branches: merchant.branches,
          phone: text(settings.storePhone) ?? merchant.user.phone,
          email: text(settings.businessEmail) ?? merchant.user.email,
          shopActivity: text(settings.shopActivity),
        },
      };
    });

    app.get("/restaurants", async (request) => {
      const { lat, lng } = languageQuery.parse(request.query);
      const deliveryLocation =
        lat !== undefined && lng !== undefined
          ? { lat, lng }
          : undefined;
      // Read-through cache: the storefront list is the hottest unauthenticated
      // query. Keyed by ~1km delivery grid + a version bumped on every
      // merchant catalog write, so updates invalidate instantly.
      const cacheVersion = (await redis.get(storefrontListVersionKey)) ?? "0";
      const locationKey =
        lat !== undefined && lng !== undefined
          ? `${lat.toFixed(2)}:${lng.toFixed(2)}`
          : "unlocated";
      const cacheKey = `storefront:restaurants:v${cacheVersion}:${locationKey}`;
      const cachedList = await redis.get(cacheKey);
      if (cachedList) {
        try {
          return JSON.parse(cachedList) as { restaurants: unknown[] };
        } catch {
          await redis.del(cacheKey);
        }
      }
      const now = new Date();
      const [merchants, sponsoredCampaigns] = await Promise.all([
        prisma.merchantProfile.findMany({
          where: {
            isVerified: true,
            acceptsOrders: true,
          },
          select: merchantSelect,
          orderBy: [
            { isPinned: "desc" },
            { pinRank: { sort: "asc", nulls: "last" } },
            { priorityScore: "desc" },
            { isSponsored: "desc" },
            { featuredRank: { sort: "asc", nulls: "last" } },
            { businessName: "asc" },
            { id: "asc" },
          ],
          take: Math.min(30, 100),
        }),
        // Active SPONSORED_TOP_RESULT campaigns pin their merchant to #1.
        prisma.announcement.findMany({
          where: {
            isActive: true,
            placement: "SPONSORED_TOP_RESULT",
            merchantId: { not: null },
            startsAt: { lte: now },
            OR: [{ endsAt: null }, { endsAt: { gte: now } }],
          },
          orderBy: [{ priority: "desc" }, { startsAt: "desc" }],
          take: 10,
          select: { id: true, merchantId: true, service: true },
        }),
      ]);
      const byId = new Map(merchants.map((merchant) => [merchant.id, merchant]));
      // Fetch sponsored merchants missing from the main page so the #1 slot
      // is guaranteed even when they rank beyond the default take.
      const missingIds = [
        ...new Set(
          sponsoredCampaigns
            .map((campaign) => campaign.merchantId)
            .filter((id): id is string => Boolean(id)),
        ),
      ].filter((id) => !byId.has(id));
      if (missingIds.length) {
        const extra = await prisma.merchantProfile.findMany({
          where: { id: { in: missingIds }, isVerified: true, acceptsOrders: true },
          select: merchantSelect,
        });
        for (const merchant of extra) byId.set(merchant.id, merchant);
      }
      const campaignByMerchant = new Map<string, string>();
      for (const campaign of sponsoredCampaigns) {
        const merchant = campaign.merchantId
          ? byId.get(campaign.merchantId)
          : undefined;
        if (
          merchant &&
          campaignTargetsMerchant(campaign.service, merchant) &&
          !campaignByMerchant.has(merchant.id)
        ) {
          campaignByMerchant.set(merchant.id, campaign.id);
        }
      }
      const ratings = await loadMerchantRatings([...byId.values()]);
      const payloads = [...byId.values()].map((merchant) =>
        toRestaurantPayload(
          merchant as MerchantRow,
          deliveryLocation,
          campaignByMerchant.get(merchant.id) ?? null,
          ratings.get(merchant.id),
        ),
      );
      payloads.sort((a, b) => {
        const sa = a.sponsoredCampaignId ? 0 : 1;
        const sb = b.sponsoredCampaignId ? 0 : 1;
        if (sa !== sb) return sa - sb;
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        const rankA = a.pinRank ?? Number.MAX_SAFE_INTEGER;
        const rankB = b.pinRank ?? Number.MAX_SAFE_INTEGER;
        if (rankA !== rankB) return rankA - rankB;
        if (a.isSponsored !== b.isSponsored) return a.isSponsored ? -1 : 1;
        const featuredA = a.featuredRank ?? Number.MAX_SAFE_INTEGER;
        const featuredB = b.featuredRank ?? Number.MAX_SAFE_INTEGER;
        if (featuredA !== featuredB) return featuredA - featuredB;
        if (a.priorityScore !== b.priorityScore) {
          return b.priorityScore - a.priorityScore;
        }
        return 0;
      });
      const result = { restaurants: payloads.slice(0, 100) };
      await redis.set(cacheKey, JSON.stringify(result), "EX", 20).catch(() => undefined);
      return result;
    });

    app.get("/restaurants/:merchantId/menu", async (request) => {
      const { merchantId } = merchantParams.parse(request.params);
      const menuQuery = z.object({
        languageCode: z.enum(["en", "hy", "ru", "fr"]).default("en"),
        branchId: z.string().cuid().optional(),
      }).strict().parse(request.query);
      const { languageCode, branchId } = menuQuery;
      const catalog = await getMerchantCatalog(merchantId);
      if (!catalog || !catalog.isVerified || !catalog.acceptsOrders) {
        throw new ApiError(404, "STORE_UNAVAILABLE", "This store is not accepting orders.");
      }
      // Branch-filtered catalog: when a branch is selected, only items that
      // branch has available today are returned — zero unavailable orders.
      let branchForFilter: Parameters<typeof branchItemAvailable>[0] | null = null;
      if (branchId) {
        const branch = await prisma.merchantBranch.findFirst({
          where: { id: branchId, merchantId, isActive: true },
          select: {
            id: true,
            itemAvailability: true,
            operatingHours: true,
            openStatus: true,
            isActive: true,
            latitude: true,
            longitude: true,
          },
        });
        if (!branch) {
          throw new ApiError(404, "BRANCH_NOT_FOUND", "Selected branch is not available.");
        }
        branchForFilter = branch;
      }
      const items = catalog.menuSections.flatMap((section) =>
        section.items
          .filter((item) => item.isInStock)
          .filter((item) =>
            !branchForFilter || branchItemAvailable(branchForFilter, item.id, item.isInStock),
          )
          .map((item) => ({
            id: item.id,
            sectionName: localizedCatalogName(
              section.i18n,
              section.name,
              languageCode,
            ),
            ...(section.iconUrl ? { sectionIconUrl: section.iconUrl } : {}),
            name: localizedCatalogName(item.i18n, item.name, languageCode),
            description: item.description ?? "",
            ...(item.imageUrl ? { photoUrl: item.imageUrl } : {}),
            priceAmd: item.priceAmd ?? 0,
            requiresPrescription: item.requiresPrescription ?? false,
            optionGroups: (item.optionGroups ?? []).map((group) => ({
              id: group.id,
              label: group.label,
              required: group.required,
              minSelections: group.minSelections,
              maxSelections: group.maxSelections,
              options: group.options.map((option) => ({
                id: option.id,
                label: option.label,
                priceAmd: option.priceDeltaAmd ?? 0,
              })),
            })),
          })),
      );
      return { items };
    });
  };
}

export const storefrontRoutes = createStorefrontRoutes();
