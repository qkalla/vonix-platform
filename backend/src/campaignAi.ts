import { z } from "zod";

/**
 * $0 campaign copy + banner generator for VONIX OPS.
 *
 * When CAMPAIGN_AI_API_KEY + CAMPAIGN_AI_BASE_URL are configured the copy is
 * produced by an OpenAI-compatible chat endpoint; otherwise a deterministic
 * zero-cost template renderer produces localized copy and an inline SVG
 * banner (returned as a data URI so it needs no storage or CDN).
 */

export const CAMPAIGN_PLACEMENTS = [
  "POPUP",
  "POPUP_MODAL",
  "HOME_HEADER",
  "HOME_BOTTOM",
  "MAIN_HOME_BANNER",
  "HOME_BELOW_SERVICES",
  "SERVICE_OPENING_HEADER",
  "VERTICAL_PROMO_STRIP",
  "FOOD_HEADER",
  "MARKET_HEADER",
  "SHOPS_HEADER",
  "PHARMACY_HEADER",
  "BEAUTY_HEADER",
  "RIDE_HEADER",
  "MOPED_HEADER",
  "CARGO_HEADER",
  "DELIVERY_HEADER",
  "SPONSORED_TOP_RESULT",
  "SPONSORED_FOOD_TOP",
  "SPONSORED_MARKET_TOP",
] as const;
export type CampaignPlacement = (typeof CAMPAIGN_PLACEMENTS)[number];

export const aiGenerateSchema = z
  .object({
    prompt: z.string().trim().min(3).max(500),
    placement: z.enum(CAMPAIGN_PLACEMENTS),
    merchantId: z.string().trim().min(4).max(64).optional(),
    merchantName: z.string().trim().min(2).max(160).optional(),
    service: z.enum([
      "ALL",
      "RIDE",
      "MOPED",
      "CARGO",
      "DELIVERY",
      "RESTAURANT",
      "GROCERY",
      "PHARMACY",
      "SHOP",
      "BEAUTY",
    ]).optional(),
    discountHint: z.string().trim().max(120).optional(),
  })
  .strict();
export type AiGenerateInput = z.infer<typeof aiGenerateSchema>;

export type GeneratedCampaign = {
  titleEn: string;
  titleRu: string;
  titleHy: string;
  titleFr: string;
  bodyEn: string;
  bodyRu: string;
  bodyHy: string;
  bodyFr: string;
  ctaLabel: string;
  ctaRoute: string;
  bannerImageUrl: string;
  placement: CampaignPlacement;
  service: NonNullable<AiGenerateInput["service"]>;
  merchantId: string | null;
};

const LOCALES = ["en", "ru", "hy", "fr"] as const;
type Locale = (typeof LOCALES)[number];

const PLACEMENT_CTA: Record<CampaignPlacement, Record<Locale, string>> = {
  POPUP: { en: "Learn more", ru: "Подробнее", hy: "Դիտել", fr: "En savoir plus" },
  POPUP_MODAL: { en: "Learn more", ru: "Подробнее", hy: "Դիտել", fr: "En savoir plus" },
  HOME_HEADER: { en: "Shop now", ru: "Смотреть", hy: "Դիտել", fr: "Voir" },
  HOME_BOTTOM: { en: "Explore offers", ru: "Смотреть акции", hy: "Դիտել առաջարկները", fr: "Voir les offres" },
  MAIN_HOME_BANNER: { en: "Explore Vonix", ru: "Смотреть", hy: "Դիտել", fr: "Découvrir" },
  HOME_BELOW_SERVICES: { en: "Explore offers", ru: "Смотреть акции", hy: "Դիտել առաջարկները", fr: "Voir les offres" },
  SERVICE_OPENING_HEADER: { en: "Continue", ru: "Продолжить", hy: "Շարունակել", fr: "Continuer" },
  VERTICAL_PROMO_STRIP: { en: "Browse offers", ru: "Смотреть", hy: "Դիտել", fr: "Voir les offres" },
  FOOD_HEADER: { en: "Order food", ru: "Заказать еду", hy: "Պատվիրել", fr: "Commander" },
  MARKET_HEADER: { en: "Browse market", ru: "В магазин", hy: "Խանութ", fr: "Voir le marché" },
  SHOPS_HEADER: { en: "Browse shops", ru: "В магазины", hy: "Դիտել խանութները", fr: "Voir les boutiques" },
  PHARMACY_HEADER: { en: "Browse pharmacy", ru: "В аптеку", hy: "Դիտել դեղատները", fr: "Voir les pharmacies" },
  BEAUTY_HEADER: { en: "Book beauty", ru: "Выбрать услуги", hy: "Դիտել ծառայությունները", fr: "Voir les services" },
  RIDE_HEADER: { en: "Book a ride", ru: "Заказать поездку", hy: "Պատվիրել ուղևորություն", fr: "Réserver un trajet" },
  MOPED_HEADER: { en: "Send with moped", ru: "Доставка на мопеде", hy: "Առաքում մոպեդով", fr: "Livrer en scooter" },
  CARGO_HEADER: { en: "Book cargo", ru: "Заказать грузовую перевозку", hy: "Պատվիրել բեռնափոխադրում", fr: "Réserver un transport" },
  DELIVERY_HEADER: { en: "Order delivery", ru: "Заказать доставку", hy: "Պատվիրել առաքում", fr: "Commander une livraison" },
  SPONSORED_TOP_RESULT: { en: "Visit store", ru: "В магазин", hy: "Դիտել", fr: "Voir la boutique" },
  SPONSORED_FOOD_TOP: { en: "Visit restaurant", ru: "В ресторан", hy: "Դիտել ռեստորանը", fr: "Voir le restaurant" },
  SPONSORED_MARKET_TOP: { en: "Visit market", ru: "В магазин", hy: "Դիտել խանութը", fr: "Voir le marché" },
};

const PLACEMENT_ROUTE: Record<CampaignPlacement, string> = {
  POPUP: "/(tabs)",
  POPUP_MODAL: "/(tabs)",
  HOME_HEADER: "/(tabs)",
  HOME_BOTTOM: "/(tabs)",
  MAIN_HOME_BANNER: "/(tabs)",
  HOME_BELOW_SERVICES: "/(tabs)",
  SERVICE_OPENING_HEADER: "/(tabs)",
  VERTICAL_PROMO_STRIP: "/services/food",
  FOOD_HEADER: "/services/food",
  MARKET_HEADER: "/services/markets",
  SHOPS_HEADER: "/services/shops",
  PHARMACY_HEADER: "/services/pharmacy",
  BEAUTY_HEADER: "/(tabs)",
  RIDE_HEADER: "/services/rides",
  MOPED_HEADER: "/services/moped",
  CARGO_HEADER: "/services/cargo",
  DELIVERY_HEADER: "/services/food",
  SPONSORED_TOP_RESULT: "/store/merchant",
  SPONSORED_FOOD_TOP: "/store/merchant",
  SPONSORED_MARKET_TOP: "/store/merchant",
};

/** Escape user-supplied text before embedding in SVG/XML. */
function xmlEscape(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/** Deterministic 1200x360 SVG banner rendered as a data URI ($0, no CDN). */
export function renderBannerSvg(input: {
  title: string;
  subtitle: string;
  badge: string;
  merchantName?: string | null;
}): string {
  const title = xmlEscape(input.title.slice(0, 60));
  const subtitle = xmlEscape(input.subtitle.slice(0, 90));
  const badge = xmlEscape(input.badge.slice(0, 24));
  const merchant = input.merchantName ? xmlEscape(input.merchantName.slice(0, 40)) : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="360" viewBox="0 0 1200 360">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1d4ed8"/><stop offset="1" stop-color="#7c3aed"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="360" fill="url(#g)"/>
  <circle cx="1080" cy="40" r="180" fill="#ffffff" opacity="0.08"/>
  <circle cx="80" cy="330" r="140" fill="#ffffff" opacity="0.06"/>
  <rect x="48" y="52" rx="22" ry="22" width="${Math.max(120, badge.length * 11 + 36)}" height="44" fill="#ffffff" opacity="0.92"/>
  <text x="66" y="82" font-family="Arial,Helvetica,sans-serif" font-size="22" font-weight="700" fill="#1e293b">${badge}</text>
  <text x="48" y="${merchant ? 168 : 180}" font-family="Arial,Helvetica,sans-serif" font-size="44" font-weight="800" fill="#ffffff">${title}</text>
  <text x="48" y="${merchant ? 214 : 226}" font-family="Arial,Helvetica,sans-serif" font-size="24" fill="#e2e8f0">${subtitle}</text>
  ${merchant ? `<text x="48" y="286" font-family="Arial,Helvetica,sans-serif" font-size="20" font-weight="600" fill="#cbd5e1">${merchant}</text>` : ""}
  <rect x="948" y="238" rx="30" ry="30" width="204" height="64" fill="#ffffff" opacity="0.95"/>
  <text x="1050" y="278" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="24" font-weight="700" fill="#1e293b">vonix</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Localized template copy — always available, always $0. */
function templateCopy(
  input: AiGenerateInput,
  merchantName: string | null,
): Record<Locale, { title: string; body: string; ctaLabel: string }> {
  const idea = input.prompt.trim().replace(/[.\s]+$/, "");
  const discount = input.discountHint?.trim();
  const subject = merchantName ?? idea;
  return {
    en: {
      title: merchantName ? `${subject} — ${discount ?? "special offer"}` : idea.slice(0, 60),
      body: merchantName
        ? `${idea}. Available now on Vonix — order in a few taps.`
        : `${idea}. Tap to explore on Vonix.`,
      ctaLabel: PLACEMENT_CTA[input.placement].en,
    },
    ru: {
      title: merchantName ? `${subject} — ${discount ?? "специальное предложение"}` : idea.slice(0, 60),
      body: merchantName
        ? `${idea}. Уже доступно в Vonix — закажите в пару касаний.`
        : `${idea}. Нажмите, чтобы посмотреть в Vonix.`,
      ctaLabel: PLACEMENT_CTA[input.placement].ru,
    },
    hy: {
      title: merchantName ? `${subject} — ${discount ?? idea.slice(0, 30)}` : idea.slice(0, 60),
      body: merchantName ? idea.slice(0, 120) : `${idea}.`,
      ctaLabel: PLACEMENT_CTA[input.placement].hy,
    },
    fr: {
      title: merchantName ? `${subject} — ${discount ?? "offre spéciale"}` : idea.slice(0, 60),
      body: merchantName
        ? `${idea}. Disponible maintenant sur Vonix — commandez en quelques taps.`
        : `${idea}. Touchez pour découvrir sur Vonix.`,
      ctaLabel: PLACEMENT_CTA[input.placement].fr,
    },
  };
}

/** Optional LLM pass-through: only used when an OpenAI-compatible endpoint
 *  is configured; any failure falls back to the template renderer. */
async function llmCopy(
  input: AiGenerateInput,
  merchantName: string | null,
): Promise<Record<Locale, { title: string; body: string; ctaLabel: string }> | null> {
  const baseUrl = process.env.CAMPAIGN_AI_BASE_URL;
  const apiKey = process.env.CAMPAIGN_AI_API_KEY;
  if (!baseUrl || !apiKey) return null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: process.env.CAMPAIGN_AI_MODEL ?? "gpt-4o-mini",
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You write short marketing copy for a ride-hailing/food-delivery app called Vonix in Armenia. Reply with JSON: {\"en\":{\"title\":\"..\",\"body\":\"..\",\"ctaLabel\":\"..\"},\"ru\":{...},\"hy\":{...},\"fr\":{...}}. Keep titles under 60 chars, bodies under 140 chars, CTA under 24 chars.",
          },
          {
            role: "user",
            content: JSON.stringify({
              prompt: input.prompt,
              placement: input.placement,
              merchantName,
              discountHint: input.discountHint ?? null,
            }),
          },
        ],
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) return null;
    const payload = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) return null;
    const parsed = JSON.parse(content) as Record<string, unknown>;
    const out = {} as Record<Locale, { title: string; body: string; ctaLabel: string }>;
    for (const locale of LOCALES) {
      const entry = parsed[locale];
      if (
        !entry ||
        typeof entry !== "object" ||
        typeof (entry as Record<string, unknown>).title !== "string" ||
        typeof (entry as Record<string, unknown>).body !== "string"
      ) {
        return null;
      }
      const e = entry as Record<string, unknown>;
      out[locale] = {
        title: String(e.title).slice(0, 120),
        body: String(e.body).slice(0, 300),
        ctaLabel:
          typeof e.ctaLabel === "string" && e.ctaLabel.trim()
            ? e.ctaLabel.trim().slice(0, 40)
            : PLACEMENT_CTA[input.placement][locale],
      };
    }
    return out;
  } catch {
    return null;
  }
}

/** Generate localized copy + banner creative. Never throws — the template
 *  fallback guarantees a $0 result even with no LLM configured. */
export async function generateCampaignCreative(
  input: AiGenerateInput,
  merchantName: string | null,
): Promise<GeneratedCampaign> {
  const copy = (await llmCopy(input, merchantName)) ?? templateCopy(input, merchantName);
  const en = copy.en;
  const ctaRoute =
    input.placement === "SPONSORED_TOP_RESULT" && input.merchantId
      ? `/store/${input.merchantId}`
      : PLACEMENT_ROUTE[input.placement];
  const badge =
    input.placement === "SPONSORED_TOP_RESULT"
      ? "Sponsored"
      : input.discountHint?.trim().slice(0, 24) || "Vonix";
  return {
    titleEn: en.title,
    titleRu: copy.ru.title,
    titleHy: copy.hy.title,
    titleFr: copy.fr.title,
    bodyEn: en.body,
    bodyRu: copy.ru.body,
    bodyHy: copy.hy.body,
    bodyFr: copy.fr.body,
    ctaLabel: en.ctaLabel,
    ctaRoute,
    bannerImageUrl: renderBannerSvg({
      title: en.title,
      subtitle: input.discountHint?.trim() || input.prompt.trim().slice(0, 90),
      badge,
      merchantName,
    }),
    placement: input.placement,
    service: input.service ?? "ALL",
    merchantId: input.merchantId ?? null,
  };
}
