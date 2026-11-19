import { Role } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";

const yerevanCenter = { lat: 40.1792, lng: 44.5151 };
const intentSchema = z.object({
  text: z.string().trim().min(3).max(1_000),
  languageCode: z.enum(["en", "ru", "hy", "fr"]).default("en"),
  location: z.object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  }).strict().optional(),
}).strict();
const ignoredWords = new Set([
  "a", "an", "and", "cheapest", "fresh", "from", "kg", "g", "gram",
  "grams", "kilo", "kilogram", "kilograms", "nearby", "of", "the", "to",
  "store", "market", "supermarket", "please", "buy", "get", "order",
]);
const localizedIgnoredWords: Record<"ru" | "hy" | "fr", ReadonlySet<string>> = {
  ru: new Set(["и", "из", "кг", "г", "магазин", "магазина", "пожалуйста", "заказать", "купить"]),
  hy: new Set(["և", "կգ", "գ", "խանութից", "խանութ", "խնդրում", "գնիր", "պատվիրիր"]),
  fr: new Set(["et", "de", "du", "des", "kg", "g", "magasin", "supermarché", "svp", "acheter", "commander"]),
};
const localizedConjunctions: Record<"ru" | "hy" | "fr", string> = {
  ru: "и",
  hy: "և",
  fr: "et",
};

function distanceMeters(
  first: { lat: number; lng: number },
  second: { lat: number; lng: number },
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latDelta = radians(second.lat - first.lat);
  const lngDelta = radians(second.lng - first.lng);
  const a =
    Math.sin(latDelta / 2) ** 2 +
    Math.cos(radians(first.lat)) *
      Math.cos(radians(second.lat)) *
      Math.sin(lngDelta / 2) ** 2;
  return Math.round(6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function normalizeTokens(value: string, languageCode: "en" | "ru" | "hy" | "fr" = "en"): string[] {
  const ignored = languageCode === "en" ? ignoredWords : localizedIgnoredWords[languageCode];
  return value
    .toLocaleLowerCase("en")
    .replace(/\d+(?:[.,]\d+)?\s*(?:kg|kilograms?|g|grams?)\b/gu, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(/\s+/u)
    .map((token) =>
      token.endsWith("ies")
        ? `${token.slice(0, -3)}y`
        : /(ches|shes|sses|xes|zes|oes)$/u.test(token)
          ? token.slice(0, -2)
          : token.replace(/s$/u, ""),
    )
    .filter((token) => token.length > 1 && !ignored.has(token));
}

export function parseItemPhrases(
  text: string,
  languageCode: "en" | "ru" | "hy" | "fr" = "en",
): { phrase: string; quantity: number }[] {
  const sanitized = text
    .replace(/\b(?:from|at)\s+(?:the\s+)?(?:cheapest\s+)?(?:nearby\s+)?(?:store|market|supermarket)\b.*$/iu, "")
    .replace(/\b(?:from|at)\s+the\s+cheapest\s+nearby\s+[^,]+$/iu, "")
    .replace(/\b(?:cheapest|nearby|please|buy|get|order)\b/giu, " ")
    .replace(/(?:магазин(?:а|е)?|супермаркет|խանութ(?:ից)?|սուպերմարկետ|magasin|supermarché)\s*$/iu, "");
  const conjunction = languageCode === "en" ? "and" : localizedConjunctions[languageCode];
  const segments = sanitized
    .split(new RegExp(`,|;|(?:^|\\s)${conjunction}(?=\\s|$)`, "iu"))
    .map((part) => part.trim())
    .filter(Boolean);
  const items = segments.map((phrase) => {
    const quantityMatch = phrase.match(/^\s*(\d{1,2})\s*(?:x|×|units?)?\b/iu);
    return {
      phrase,
      quantity: quantityMatch ? Math.min(99, Math.max(1, Number(quantityMatch[1]))) : 1,
    };
  }).filter(({ phrase }) => normalizeTokens(phrase, languageCode).length > 0);
  if (!items.length || items.length > 20) {
    throw new ApiError(400, "INTENT_ITEMS_NOT_FOUND", "List products separated by commas or “and”.");
  }
  return items;
}

function matchScore(phrase: string, product: string, languageCode: "en" | "ru" | "hy" | "fr"): number {
  const requested = normalizeTokens(phrase, languageCode);
  const available = new Set(normalizeTokens(product, languageCode));
  const matched = requested.filter((token) => available.has(token)).length;
  return requested.length ? matched / requested.length : 0;
}

export async function aiConciergeRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", app.authenticate);
  const queryCatalog = async (request: FastifyRequest) => {
    if (!request.user.roles.includes(Role.CLIENT)) {
      throw new ApiError(403, "CUSTOMER_ACCESS_REQUIRED", "A customer account is required.");
    }
    const input = intentSchema.parse(request.body);
    const origin = input.location ?? yerevanCenter;
    if (distanceMeters(origin, yerevanCenter) > 30_000) {
      throw new ApiError(
        400,
        "CONCIERGE_LOCATION_OUTSIDE_YEREVAN",
        "The concierge is currently available within Yerevan.",
      );
    }
    const requestedItems = parseItemPhrases(input.text, input.languageCode);
    const merchants = await prisma.merchantProfile.findMany({
      where: { isVerified: true, acceptsOrders: true },
      select: {
        id: true,
        businessName: true,
        category: true,
        address: true,
        latitude: true,
        longitude: true,
        menuSections: {
          select: {
            items: {
              where: { isInStock: true },
              select: {
                id: true,
                name: true,
                description: true,
                priceAmd: true,
                optionGroups: { select: { required: true, minSelections: true } },
              },
            },
          },
        },
      },
    });
    const carts = merchants.map((merchant) => {
      const products = merchant.menuSections
        .flatMap((section) => section.items)
        .filter((product) =>
          product.optionGroups.every(
            (group) => !group.required && group.minSelections === 0,
          ),
        );
      const lines = requestedItems.map(({ phrase, quantity }) => {
        const candidate = products
          .map((product) => ({
            product,
            score: Math.max(
              matchScore(phrase, product.name, input.languageCode),
              matchScore(phrase, `${product.name} ${product.description ?? ""}`, input.languageCode),
            ),
          }))
          .filter(({ score }) => score >= 0.5)
          .sort((left, right) =>
            right.score - left.score ||
            left.product.priceAmd - right.product.priceAmd,
          )[0];
        if (!candidate) return null;
        return {
          menuItemId: candidate.product.id,
          name: candidate.product.name,
          quantity,
          unitPriceAmd: candidate.product.priceAmd,
          lineTotalAmd: candidate.product.priceAmd * quantity,
          selectedAddons: [],
        };
      });
      if (lines.some((line) => line === null)) return null;
      const items = lines.filter((line): line is NonNullable<typeof line> => line !== null);
      return {
        merchant: {
          id: merchant.id,
          name: merchant.businessName,
          category: merchant.category,
          address: merchant.address,
          location: { lat: Number(merchant.latitude), lng: Number(merchant.longitude) },
        },
        distanceMeters: distanceMeters(origin, {
          lat: Number(merchant.latitude),
          lng: Number(merchant.longitude),
        }),
        items,
        subtotalAmd: items.reduce((sum, item) => sum + item.lineTotalAmd, 0),
      };
    }).filter(
      (cart): cart is NonNullable<typeof cart> =>
        cart !== null && cart.distanceMeters <= 20_000,
    );
    const best = carts.sort((left, right) =>
      left.subtotalAmd - right.subtotalAmd ||
      left.distanceMeters - right.distanceMeters,
    )[0];
    if (!best) {
      throw new ApiError(
        404,
        "CONCIERGE_ITEMS_UNAVAILABLE",
        "No nearby Yerevan store has every requested item in stock.",
      );
    }
    return {
      merchant: best.merchant,
      items: best.items,
      subtotalAmd: best.subtotalAmd,
      distanceMeters: best.distanceMeters,
      currency: "AMD",
      languageCode: input.languageCode,
      checkout: { ready: true, quoteRequired: true },
    };
  };
  app.post("/parse-intent", queryCatalog);
  app.post("/query", queryCatalog);
}
