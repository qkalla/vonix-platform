import {
  formatYerevanTime,
  storeAvailability,
} from "../storeHours.js";
import { CatalogCategory } from "@prisma/client";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { getMerchantCatalog } from "../catalogCache.js";
import { prisma } from "../db.js";
import { merchantIdSchema } from "../entityIds.js";
import { ApiError } from "../errors.js";
import { selectNearestMerchantBranch } from "../merchantBranchRouting.js";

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
const DEFAULT_DELIVERY_LOCATION = { lat: 40.1792, lng: 44.5151 };

function estimatedDeliveryMinutes(distanceMeters: number): number {
  const ridingMinutes = (distanceMeters / 1000 / 18) * 60;
  return Math.min(75, Math.max(20, Math.ceil(15 + ridingMinutes)));
}

const FOOD_RETAIL_NAME =
  /(sweet|cand(y|ies)|chocolate|confection|cookie|candy shop|baklav|сладост|шоколад|кондитер|քաղցր)/i;

function isFoodRetailShop(businessName: string): boolean {
  return FOOD_RETAIL_NAME.test(businessName);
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

export function createStorefrontRoutes(): FastifyPluginAsync {
  return async (app) => {
    app.get("/restaurants", async (request) => {
      const { lat, lng } = languageQuery.parse(request.query);
      const deliveryLocation =
        lat !== undefined && lng !== undefined
          ? { lat, lng }
          : DEFAULT_DELIVERY_LOCATION;
      const merchants = await prisma.merchantProfile.findMany({
        where: {
          isVerified: true,
          acceptsOrders: true,
        },
        select: {
          id: true,
          businessName: true,
          category: true,
          address: true,
          latitude: true,
          longitude: true,
          isSponsored: true,
          imageUrl: true,
          acceptsOrders: true,
          storeSettings: true,
          branches: {
            where: { isActive: true },
            select: {
              id: true,
              name: true,
              address: true,
              latitude: true,
              longitude: true,
            },
          },
        },
        orderBy: [
          { isSponsored: "desc" },
          { featuredRank: { sort: "asc", nulls: "last" } },
          { businessName: "asc" },
          { id: "asc" },
        ],
        take: 100,
      });
      return {
        restaurants: merchants.map((merchant) => {
          const candidates = [
            {
              id: null,
              name: merchant.businessName,
              address: merchant.address,
              latitude: merchant.latitude,
              longitude: merchant.longitude,
            },
            ...merchant.branches,
          ];
          const { branch: nearestBranch, distanceKm } =
            selectNearestMerchantBranch(deliveryLocation, candidates);
          const distanceMeters = Math.round(distanceKm * 1_000 * 1.25);
          const isYerevan =
            Number(nearestBranch.latitude) >= 40.05 &&
            Number(nearestBranch.latitude) <= 40.30 &&
            Number(nearestBranch.longitude) >= 44.30 &&
            Number(nearestBranch.longitude) <= 44.70;
          return {
            id: merchant.id,
            name: merchant.businessName,
            town: isYerevan ? "Yerevan" : "Armenia",
            region: isYerevan ? "Yerevan" : "Regional Armenia",
            address: nearestBranch.address,
            photoUrl: merchant.imageUrl ?? undefined,
            isSponsored: merchant.isSponsored,
            rating: 0,
            distanceMeters,
            nearestBranch: {
              id: nearestBranch.id,
              name: nearestBranch.name,
              address: nearestBranch.address,
              location: {
                lat: Number(nearestBranch.latitude),
                lng: Number(nearestBranch.longitude),
              },
            },
            deliveryMinutes: estimatedDeliveryMinutes(distanceMeters),
            minimumOrderAmd: 0,
            availability: (() => {
              const a = storeAvailability({
                acceptsOrders: merchant.acceptsOrders,
                storeSettings: merchant.storeSettings,
              });
              return {
                openNow: a.openNow,
                opensAt: a.opensAt,
                opensAtLabel: formatYerevanTime(a.opensAt),
              };
            })(),
            ...publicStoreCategory(merchant.category, merchant.businessName),
          };
        }),
      };
    });

    app.get("/restaurants/:merchantId/menu", async (request) => {
      const { merchantId } = merchantParams.parse(request.params);
      const { languageCode } = languageQuery.parse(request.query);
      const catalog = await getMerchantCatalog(merchantId);
      if (!catalog || !catalog.isVerified || !catalog.acceptsOrders) {
        throw new ApiError(404, "STORE_UNAVAILABLE", "This store is not accepting orders.");
      }
      const items = catalog.menuSections.flatMap((section) =>
        section.items
          .filter((item) => item.isInStock)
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
            priceAmd: item.priceAmd,
            requiresPrescription: item.requiresPrescription,
            optionGroups: item.optionGroups.map((group) => ({
              id: group.id,
              label: group.label,
              required: group.required,
              minSelections: group.minSelections,
              maxSelections: group.maxSelections,
              options: group.options.map((option) => ({
                id: option.id,
                label: option.label,
                priceAmd: option.priceDeltaAmd,
              })),
            })),
          })),
      );
      return { items };
    });
  };
}

export const storefrontRoutes = createStorefrontRoutes();
