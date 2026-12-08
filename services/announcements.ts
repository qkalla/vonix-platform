import { api } from "@/services/api";
import type { AppLanguage } from "@/services/language";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { API_BASE_URL } from "@/config";

const VIEWS_KEY = "vonix.announcementViews.v1";
const ANNOUNCEMENT_CACHE_KEY = "vonix.announcementCache.v1";
const DISMISSED_SPONSOR_KEY = "vonix.dismissedSponsorBanner.v1";
const ANNOUNCEMENT_CACHE_MS = 30_000;
const announcementCache = new Map<
  string,
  { updatedAt: number; items: LiveAnnouncement[] }
>();

export type AnnouncementPlacement =
  | "POPUP"
  | "POPUP_MODAL"
  | "MAIN_HOME_BANNER"
  | "SERVICE_OPENING_HEADER"
  | "VERTICAL_PROMO_STRIP"
  | "HOME_HEADER"
  | "HOME_BOTTOM"
  | "FOOD_HEADER"
  | "MARKET_HEADER"
  | "SHOPS_HEADER"
  | "PHARMACY_HEADER"
  | "BEAUTY_HEADER"
  | "RIDE_HEADER"
  | "MOPED_HEADER"
  | "CARGO_HEADER"
  | "DELIVERY_HEADER"
  | "SPONSORED_TOP_RESULT";

export type AnnouncementService =
  | "ALL"
  | "RIDE"
  | "MOPED"
  | "CARGO"
  | "DELIVERY"
  | "RESTAURANT"
  | "GROCERY"
  | "PHARMACY"
  | "SHOP"
  | "BEAUTY";

export type LiveAnnouncement = {
  id: string;
  type: "POPUP" | "BANNER" | "PUSH";
  placement: AnnouncementPlacement | null;
  service: AnnouncementService | null;
  merchantId: string | null;
  title: string;
  body: string;
  imageUrl: string | null;
  badgeText: string | null;
  promoCode: string | null;
  accentColor: string | null;
  ctaLabel: string | null;
  ctaRoute: string | null;
  frequencyCap: number;
  themeStyle: Record<string, unknown> | null;
  merchant: {
    id: string;
    businessName: string;
    slug: string | null;
    imageUrl: string | null;
    category: string | null;
  } | null;
  startsAt?: string;
  endsAt?: string | null;
};

const dismissedAnnouncementKeys = new Set<string>();
const dismissalListeners = new Set<() => void>();

function announcementDismissalKey(
  id: string,
  placement: string | null,
  service: AnnouncementService | null,
): string {
  return `${placement ?? "MAIN_HOME_BANNER"}:${service ?? "ALL"}:${id}`;
}

export function isAnnouncementDismissed(
  id: string,
  placement: string | null,
  service: AnnouncementService | null = null,
): boolean {
  return dismissedAnnouncementKeys.has(
    announcementDismissalKey(id, placement, service),
  );
}

export function dismissAnnouncement(
  id: string,
  placement: string | null,
  service: AnnouncementService | null = null,
): void {
  dismissedAnnouncementKeys.add(
    announcementDismissalKey(id, placement, service),
  );
  dismissalListeners.forEach((listener) => listener());
}

export function subscribeAnnouncementDismissals(
  listener: () => void,
): () => void {
  dismissalListeners.add(listener);
  return () => dismissalListeners.delete(listener);
}

export function resolveAnnouncementImageUrl(
  imageUrl: string | null | undefined,
): string | null {
  const value = imageUrl?.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("//")) return `https:${value}`;
  if (/^data:image\//i.test(value)) return value;
  if (!API_BASE_URL) return null;
  return `${API_BASE_URL.replace(/\/+$/, "")}/${value.replace(/^\/+/, "")}`;
}

export function getAnnouncementRoute(
  announcement: Pick<
    LiveAnnouncement,
    "ctaRoute" | "merchant" | "merchantId" | "promoCode" | "service"
  >,
): string {
  const ctaRoute = announcement.ctaRoute?.trim();
  if (ctaRoute?.startsWith("/") && !ctaRoute.startsWith("//")) {
    return ctaRoute;
  }
  const merchantId = announcement.merchant?.id ?? announcement.merchantId;
  if (merchantId) {
    return `/store/${encodeURIComponent(merchantId)}`;
  }
  switch (announcement.service) {
    case "RIDE":
      return "/ride-selection";
    case "MOPED":
      return "/moped";
    case "CARGO":
      return "/cargo";
    case "DELIVERY":
      return "/delivery";
    case "RESTAURANT":
      return "/services/restaurants";
    case "GROCERY":
      return "/services/markets";
    case "PHARMACY":
      return "/services/pharmacy";
    case "SHOP":
      return "/services/shops";
    case "BEAUTY":
      return "/services/shops/beauty";
    default:
      return announcement.promoCode
        ? `/checkout?promoCode=${encodeURIComponent(announcement.promoCode)}`
        : "/(tabs)/services";
  }
}

/** Last-clicked campaign id — echoed on order placement for attribution. */
const LAST_CAMPAIGN_KEY = "vonix.lastCampaignClick.v1";

export async function rememberCampaignClick(id: string): Promise<void> {
  try {
    await AsyncStorage.setItem(LAST_CAMPAIGN_KEY, id);
  } catch {
    // non-fatal
  }
}

export async function getLastCampaignClick(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(LAST_CAMPAIGN_KEY);
  } catch {
    return null;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseAnnouncement(raw: unknown): LiveAnnouncement | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== "string" ||
    !raw.id ||
    typeof raw.title !== "string" ||
    typeof raw.body !== "string"
  ) {
    return null;
  }
  const type =
    raw.type === "POPUP" || raw.type === "BANNER" || raw.type === "PUSH"
      ? raw.type
      : "BANNER";
  const placement =
    raw.placement === "POPUP" ||
    raw.placement === "POPUP_MODAL" ||
    raw.placement === "MAIN_HOME_BANNER" ||
    raw.placement === "SERVICE_OPENING_HEADER" ||
    raw.placement === "VERTICAL_PROMO_STRIP" ||
    raw.placement === "HOME_HEADER" ||
    raw.placement === "HOME_BOTTOM" ||
    raw.placement === "FOOD_HEADER" ||
    raw.placement === "MARKET_HEADER" ||
    raw.placement === "SHOPS_HEADER" ||
    raw.placement === "PHARMACY_HEADER" ||
    raw.placement === "BEAUTY_HEADER" ||
    raw.placement === "RIDE_HEADER" ||
    raw.placement === "MOPED_HEADER" ||
    raw.placement === "CARGO_HEADER" ||
    raw.placement === "DELIVERY_HEADER" ||
    raw.placement === "SPONSORED_TOP_RESULT"
      ? raw.placement
      : null;
  const service =
    raw.service === "ALL" ||
    raw.service === "RIDE" ||
    raw.service === "MOPED" ||
    raw.service === "CARGO" ||
    raw.service === "DELIVERY" ||
    raw.service === "RESTAURANT" ||
    raw.service === "GROCERY" ||
    raw.service === "PHARMACY" ||
    raw.service === "SHOP" ||
    raw.service === "BEAUTY"
      ? raw.service
      : null;
  const merchant =
    isRecord(raw.merchant) && typeof raw.merchant.id === "string"
      ? {
          id: raw.merchant.id,
          businessName:
            typeof raw.merchant.businessName === "string"
              ? raw.merchant.businessName
              : "",
          slug: typeof raw.merchant.slug === "string" ? raw.merchant.slug : null,
          imageUrl:
            typeof raw.merchant.imageUrl === "string" ? raw.merchant.imageUrl : null,
          category:
            typeof raw.merchant.category === "string" ? raw.merchant.category : null,
        }
      : null;
  return {
    id: raw.id,
    type,
    placement,
    service,
    merchantId: typeof raw.merchantId === "string" ? raw.merchantId : null,
    title: raw.title,
    body: raw.body,
    imageUrl: typeof raw.imageUrl === "string" && raw.imageUrl.trim() ? raw.imageUrl.trim() : null,
    badgeText: typeof raw.badgeText === "string" && raw.badgeText.trim() ? raw.badgeText.trim() : null,
    promoCode: typeof raw.promoCode === "string" && raw.promoCode.trim() ? raw.promoCode.trim() : null,
    accentColor: typeof raw.accentColor === "string" && /^#[\da-f]{6}$/i.test(raw.accentColor) ? raw.accentColor : null,
    ctaLabel: typeof raw.ctaLabel === "string" && raw.ctaLabel.trim() ? raw.ctaLabel.trim() : null,
    ctaRoute: typeof raw.ctaRoute === "string" && raw.ctaRoute.trim() ? raw.ctaRoute.trim() : null,
    frequencyCap:
      typeof raw.frequencyCap === "number" && Number.isFinite(raw.frequencyCap)
        ? Math.max(1, Math.round(raw.frequencyCap))
        : 3,
    themeStyle: isRecord(raw.themeStyle) ? raw.themeStyle : null,
    merchant,
    startsAt: typeof raw.startsAt === "string" ? raw.startsAt : undefined,
    endsAt: typeof raw.endsAt === "string" ? raw.endsAt : null,
  };
}

async function loadPersistedAnnouncements(
  cacheKey: string,
): Promise<LiveAnnouncement[] | null> {
  try {
    const raw = await AsyncStorage.getItem(ANNOUNCEMENT_CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !Array.isArray(parsed[cacheKey])) return null;
    return parsed[cacheKey]
      .map(parseAnnouncement)
      .filter((item): item is LiveAnnouncement => item !== null);
  } catch {
    return null;
  }
}

async function persistAnnouncements(
  cacheKey: string,
  announcements: LiveAnnouncement[],
): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(ANNOUNCEMENT_CACHE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    const current = isRecord(parsed) ? parsed : {};
    await AsyncStorage.setItem(
      ANNOUNCEMENT_CACHE_KEY,
      JSON.stringify({ ...current, [cacheKey]: announcements }),
    );
  } catch {
    // A failed disk cache write must not interrupt live campaign delivery.
  }
}

export async function fetchActiveAnnouncements(
  locale: AppLanguage,
  placement?: AnnouncementPlacement,
  service?: AnnouncementService,
  options?: {
    fresh?: boolean;
    location?: { lat: number; lng: number };
  },
): Promise<LiveAnnouncement[]> {
  const location = options?.location;
  const hasValidLocation =
    location &&
    Number.isFinite(location.lat) &&
    location.lat >= -90 &&
    location.lat <= 90 &&
    Number.isFinite(location.lng) &&
    location.lng >= -180 &&
    location.lng <= 180;
  const locationKey = hasValidLocation
    ? `${location.lat.toFixed(3)},${location.lng.toFixed(3)}`
    : "global";
  const cacheKey = `${locale}:${placement ?? "all"}:${service ?? "all"}:${locationKey}`;
  const cached = announcementCache.get(cacheKey);
  if (
    !options?.fresh &&
    cached &&
    Date.now() - cached.updatedAt < ANNOUNCEMENT_CACHE_MS
  ) {
    return cached.items;
  }

  try {
    const params = new URLSearchParams({ locale });
    if (hasValidLocation) {
      params.set("lat", String(location.lat));
      params.set("lng", String(location.lng));
    }
    if (placement) params.set("placement", placement);
    if (service) {
      params.set("service", service);
    } else if (placement === "FOOD_HEADER") {
      params.set("service", "RESTAURANT");
    }
    const res = await api.get<{ announcements?: unknown[] }>(
      `/app/announcements?${params.toString()}`,
      {
        authenticated: false,
        retryOnUnauthorized: false,
        cache: "no-store",
      },
    );
    const list = Array.isArray(res.announcements) ? res.announcements : [];
    const items = list
      .map(parseAnnouncement)
      .filter((item): item is LiveAnnouncement => item !== null);
    announcementCache.set(cacheKey, { updatedAt: Date.now(), items });
    await persistAnnouncements(cacheKey, items);
    return items;
  } catch {
    if (cached) return cached.items;
    const persisted = await loadPersistedAnnouncements(cacheKey);
    if (persisted) {
      announcementCache.set(cacheKey, {
        updatedAt: Date.now(),
        items: persisted,
      });
      return persisted;
    }
    return [];
  }
}

export async function getAnnouncementViewCounts(): Promise<Record<string, number>> {
  try {
    const raw = await AsyncStorage.getItem(VIEWS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return isRecord(parsed) ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export async function recordLocalAnnouncementView(id: string): Promise<void> {
  try {
    const counts = await getAnnouncementViewCounts();
    counts[id] = (typeof counts[id] === "number" ? counts[id] : 0) + 1;
    await AsyncStorage.setItem(VIEWS_KEY, JSON.stringify(counts));
  } catch {
    // non-fatal
  }
}

export async function isSponsorBannerDismissed(id: string): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(DISMISSED_SPONSOR_KEY);
    return raw === id;
  } catch {
    return false;
  }
}

export async function dismissSponsorBanner(id: string): Promise<void> {
  await AsyncStorage.setItem(DISMISSED_SPONSOR_KEY, id).catch(() => undefined);
}

export function trackAnnouncementImpression(id: string): void {
  void api
    .post(`/announcements/${encodeURIComponent(id)}/impression`, {}, {
      authenticated: false,
      retryOnUnauthorized: false,
    })
    .catch(() => undefined);
}

export function trackAnnouncementClick(id: string): void {
  void rememberCampaignClick(id);
  void api
    .post(`/announcements/${encodeURIComponent(id)}/click`, {}, {
      authenticated: false,
      retryOnUnauthorized: false,
    })
    .catch(() => undefined);
}
