import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";

const querySchema = z.object({
  q: z.string().trim().min(2).max(80),
  lat: z.coerce.number().finite().min(-90).max(90).optional(),
  lng: z.coerce.number().finite().min(-180).max(180).optional(),
  lang: z.enum(["en", "hy", "ru", "fr"]).optional(),
  vertical: z.enum(["food", "market"]).optional(),
});

const like = (q: string) => `%${q.replace(/[%_\\]/g, "")}%`;

/** Great-circle km between two points. */
function distanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) ** 2;
  return 6_371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

type MerchantRow = {
  id: string;
  businessName: string;
  category: string;
  imageUrl: string | null;
  isVerified: boolean;
  acceptsOrders: boolean;
  latitude: number;
  longitude: number;
};

type SectionRow = {
  id: string;
  name: string;
  i18n: unknown;
  iconUrl: string | null;
  merchantId: string;
  businessName: string;
  category: string;
};

type ItemRow = {
  id: string;
  name: string;
  i18n: unknown;
  description: string | null;
  priceAmd: number;
  imageUrl: string | null;
  requiresPrescription: boolean;
  merchantId: string;
  businessName: string;
  category: string;
  sectionName: string;
  sectionI18n: unknown;
};

function localized(
  i18n: unknown,
  fallback: string,
  preferred?: string,
): string {
  if (i18n && typeof i18n === "object" && !Array.isArray(i18n)) {
    const names = (i18n as { name?: Record<string, string> }).name;
    if (names && typeof names === "object") {
      const order = preferred
        ? [preferred, "en", "hy", "ru", "fr"].filter(
            (lang, index, all) => all.indexOf(lang) === index,
          )
        : ["en", "hy", "ru", "fr"];
      for (const lang of order) {
        const value = names[lang];
        if (typeof value === "string" && value.trim()) return value.trim();
      }
    }
  }
  return fallback;
}

/**
 * GET /v1/search?q=...&lat=..&lng=..
 * Unified marketplace search across merchants and catalog items. Matches
 * names/descriptions plus the stored i18n JSON (en/hy/ru/fr) with substring
 * and prefix matching so partial and transliterated queries work.
 */
export async function searchRoutes(app: FastifyInstance) {
  app.get("/", async (request) => {
    const parsed = querySchema.safeParse(request.query);
    if (!parsed.success) {
      return { merchants: [], items: [], query: "" };
    }
    const { q, lat, lng, lang, vertical } = parsed.data;
    const pattern = like(q);
    const prefix = `${q.replace(/[%_\\]/g, "")}%`;
    // CatalogCategory enum: FOOD, GROCERY, PHARMACY, BEAUTY, SHOP
    const verticalFilter = vertical === "food"
      ? `AND mp."category" = 'FOOD'`
      : vertical === "market"
        ? `AND mp."category" IN ('SHOP', 'GROCERY', 'PHARMACY', 'BEAUTY')`
        : "";

    const [merchantRows, itemRows, sectionRows] = await Promise.all([
      prisma.$queryRaw<MerchantRow[]>`
        SELECT mp."id", mp."businessName", mp."category"::text AS "category",
               mp."imageUrl", mp."isVerified", mp."acceptsOrders",
               mp."latitude"::float8 AS "latitude", mp."longitude"::float8 AS "longitude"
        FROM "MerchantProfile" mp
        WHERE mp."isVerified" = true
          AND mp."acceptsOrders" = true
          ${verticalFilter}
          AND (
            mp."businessName" ILIKE ${pattern}
            OR mp."businessName" ILIKE ${prefix}
            OR mp."address" ILIKE ${pattern}
          )
        ORDER BY
          CASE
            WHEN mp."isPinned" = true
              AND (mp."pinnedUntil" IS NULL OR mp."pinnedUntil" > NOW())
            THEN 0 ELSE 1
          END,
          CASE
            WHEN mp."isPinned" = true
              AND (mp."pinnedUntil" IS NULL OR mp."pinnedUntil" > NOW())
            THEN mp."pinRank"
          END ASC NULLS LAST,
          mp."isSponsored" DESC, mp."businessName" ASC
        LIMIT 12
      `,
      prisma.$queryRaw<ItemRow[]>`
        SELECT ci."id", ci."name", ci."i18n", ci."description",
               ci."priceAmd", ci."imageUrl", ci."requiresPrescription",
               ms."merchantId", mp."businessName",
               mp."category"::text AS "category", ms."name" AS "sectionName",
               ms."i18n" AS "sectionI18n"
        FROM "CatalogItem" ci
        JOIN "MenuSection" ms ON ms."id" = ci."sectionId"
        JOIN "MerchantProfile" mp ON mp."id" = ms."merchantId"
        WHERE mp."isVerified" = true
          AND mp."acceptsOrders" = true
          ${verticalFilter}
          AND ci."isInStock" = true
          AND (
            ci."name" ILIKE ${pattern}
            OR ci."name" ILIKE ${prefix}
            OR ci."description" ILIKE ${pattern}
            OR ci."i18n"::text ILIKE ${pattern}
            OR ms."name" ILIKE ${pattern}
            OR ms."i18n"::text ILIKE ${pattern}
          )
        ORDER BY
          CASE WHEN lower(ci."name") = lower(${q}) THEN 0
               WHEN ci."name" ILIKE ${prefix} THEN 1
               ELSE 2 END,
          ci."priceAmd" ASC
        LIMIT 16
      `,
      prisma.$queryRaw<SectionRow[]>`
        SELECT ms."id", ms."name", ms."i18n", ms."iconUrl",
               ms."merchantId", mp."businessName",
               mp."category"::text AS "category"
        FROM "MenuSection" ms
        JOIN "MerchantProfile" mp ON mp."id" = ms."merchantId"
        WHERE mp."isVerified" = true
          AND mp."acceptsOrders" = true
          ${verticalFilter}
          AND (
            ms."name" ILIKE ${pattern}
            OR ms."name" ILIKE ${prefix}
            OR ms."i18n"::text ILIKE ${pattern}
          )
        ORDER BY ms."name" ASC
        LIMIT 10
      `,
    ]);

    const hasOrigin = lat !== undefined && lng !== undefined;
    const merchants = merchantRows.map((row) => {
      const distance = hasOrigin
        ? distanceKm(lat, lng, Number(row.latitude), Number(row.longitude))
        : null;
      return {
        id: row.id,
        name: row.businessName,
        category: row.category,
        imageUrl: row.imageUrl,
        open: row.acceptsOrders,
        verified: row.isVerified,
        distanceKm: distance === null ? null : Math.round(distance * 10) / 10,
        // Straight-line ETA estimate at ~22 km/h city speed; the live OSRM
        // ETA is shown once the customer opens the merchant.
        etaMinutes:
          distance === null ? null : Math.max(5, Math.round((distance / 22) * 60)),
        latitude: Number(row.latitude),
        longitude: Number(row.longitude),
      };
    });

    const items = itemRows.map((row) => ({
      id: row.id,
      name: localized(row.i18n, row.name, lang),
      baseName: row.name,
      description: row.description,
      priceAmd: row.priceAmd,
      currency: "AMD",
      requiresPrescription: row.requiresPrescription === true,
      imageUrl: row.imageUrl,
      merchantId: row.merchantId,
      merchantName: row.businessName,
      category: row.category,
      sectionName: localized(row.sectionI18n, row.sectionName, lang),
    }));

    const sections = sectionRows.map((row) => ({
      id: row.id,
      name: localized(row.i18n, row.name, lang),
      iconUrl: row.iconUrl,
      merchantId: row.merchantId,
      merchantName: row.businessName,
      category: row.category,
    }));

    return { query: q, merchants, items, sections };
  });
}
