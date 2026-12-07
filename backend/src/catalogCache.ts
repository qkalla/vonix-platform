import { prisma } from "./db.js";
import { redis } from "./redis.js";

export const merchantCatalogCacheKey = (merchantId: string) =>
  `catalog:merchant:${merchantId}:v3`;

export const storefrontListVersionKey = "storefront:restaurants:version";

export async function invalidateMerchantCatalog(
  merchantId: string,
): Promise<void> {
  await Promise.allSettled([
    redis.del(merchantCatalogCacheKey(merchantId)),
    // Bump the storefront list version so every cached /restaurants
    // payload invalidates instantly on any merchant catalog write.
    redis.incr(storefrontListVersionKey),
  ]);
}

export async function getMerchantCatalog(merchantId: string) {
  const key = merchantCatalogCacheKey(merchantId);
  const cached = await redis.get(key);
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as Awaited<ReturnType<typeof loadMerchantCatalog>>;
      for (const section of parsed?.menuSections ?? []) {
        for (const item of section.items) {
          if (typeof item.updatedAt === "string") {
            item.updatedAt = new Date(item.updatedAt);
          }
        }
      }
      return parsed;
    } catch {
      await redis.del(key);
    }
  }
  const catalog = await loadMerchantCatalog(merchantId);
  if (catalog) await redis.set(key, JSON.stringify(catalog), "EX", 60);
  return catalog;
}

async function loadMerchantCatalog(merchantId: string) {
  return prisma.merchantProfile.findUnique({
    where: { id: merchantId },
    select: {
      id: true,
      businessName: true,
      category: true,
      address: true,
      imageUrl: true,
      acceptsOrders: true,
      isVerified: true,
      menuSections: {
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          iconUrl: true,
          i18n: true,
          sortOrder: true,
          items: {
            orderBy: [{ name: "asc" }],
            select: {
              id: true,
              sectionId: true,
              name: true,
              i18n: true,
              description: true,
              category: true,
              priceAmd: true,
              currency: true,
              imageUrl: true,
              sku: true,
              barcode: true,
              isInStock: true,
              requiresPrescription: true,
              weightGrams: true,
              lengthCm: true,
              widthCm: true,
              heightCm: true,
              updatedAt: true,
              optionGroups: {
                orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
                select: {
                  id: true,
                  label: true,
                  required: true,
                  minSelections: true,
                  maxSelections: true,
                  options: {
                    where: { isAvailable: true },
                    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
                    select: {
                      id: true,
                      label: true,
                      priceDeltaAmd: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
}
