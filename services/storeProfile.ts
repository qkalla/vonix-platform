import { getApiBaseUrl } from "@/config";
import {
  getPartnerAccessToken,
  partnerAuthenticatedFetch,
} from "@/services/partnerOnboarding";

/**
 * Merchant storefront profile (Uber Eats / Yandex Eats standard): branding,
 * owner & legal info, contacts, weekly hours and operations — persisted in
 * neondb via MerchantProfile.storeSettings and synced to the consumer app.
 */

export type StoreDayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export type StoreHoursWindow = { open: string; close: string };

export type BranchOperatingHours = Record<
  string,
  { open: string; close: string }
>;

export type MerchantBranchInfo = {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  isActive: boolean;
  district?: string | null;
  resolvedAddress?: string | null;
  operatingHours?: BranchOperatingHours | null;
  openStatus?: "open" | "busy" | "paused" | "closed" | string;
  openNow?: boolean;
  itemAvailability?: Record<
    string,
    { available?: boolean; stock?: number | null }
  > | null;
};

export type MerchantBranchPatch = {
  name?: string;
  address?: string;
  isActive?: boolean;
  openStatus?: "open" | "busy" | "paused" | "closed";
  operatingHours?: BranchOperatingHours | null;
  itemAvailability?: Record<
    string,
    { available?: boolean; stock?: number | null }
  > | null;
};

export type StoreProfile = {
  id: string;
  businessName: string;
  category: string;
  address: string;
  latitude: number;
  longitude: number;
  imageUrl: string | null;
  taxRegistrationNumber: string | null;
  verificationStatus: string;
  isVerified: boolean;
  acceptsOrders: boolean;
  storeSettings: Record<string, unknown>;
  branches: MerchantBranchInfo[];
};

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function storeProfileField(
  profile: StoreProfile,
  key: string,
): string | number | boolean | null {
  const raw = profile.storeSettings[key];
  if (typeof raw === "string") return raw;
  if (typeof raw === "number" || typeof raw === "boolean") return raw;
  return null;
}

export function storeOperatingHours(
  profile: StoreProfile,
): Partial<Record<StoreDayKey, StoreHoursWindow>> {
  const raw = profile.storeSettings.operatingHours;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const result: Partial<Record<StoreDayKey, StoreHoursWindow>> = {};
  for (const [day, value] of Object.entries(raw as Record<string, unknown>)) {
    const window = asRecord(value);
    if (typeof window.open === "string" && typeof window.close === "string") {
      result[day as StoreDayKey] = { open: window.open, close: window.close };
    }
  }
  return result;
}

async function storeRequest(path: string, init: RequestInit = {}): Promise<unknown> {
  const token = await getPartnerAccessToken();
  if (!token) throw new Error("Sign in as a merchant partner to continue.");
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const response = await partnerAuthenticatedFetch(
    `${getApiBaseUrl("Store profile")}${path}`,
    { ...init, headers },
  );
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message =
      typeof body === "object" &&
      body !== null &&
      "message" in body &&
      typeof body.message === "string"
        ? body.message
        : `Store profile service returned ${response.status}.`;
    throw new Error(message);
  }
  return response.json();
}

export async function fetchStoreProfile(): Promise<StoreProfile> {
  const data = asRecord(await storeRequest("/v1/merchants/me/store"));
  const merchant = asRecord(data.merchant);
  if (!merchant.id) throw new Error("Store profile service returned invalid data.");
  const settings = asRecord(merchant.storeSettings);
  return {
    id: String(merchant.id),
    businessName: String(merchant.businessName ?? ""),
    category: String(merchant.category ?? ""),
    address: String(merchant.address ?? ""),
    latitude: num(merchant.latitude) ?? 0,
    longitude: num(merchant.longitude) ?? 0,
    imageUrl: str(merchant.imageUrl),
    taxRegistrationNumber: str(merchant.taxRegistrationNumber),
    verificationStatus: String(merchant.verificationStatus ?? "UNVERIFIED"),
    isVerified: merchant.isVerified === true,
    acceptsOrders: merchant.acceptsOrders === true,
    storeSettings: settings,
    branches: Array.isArray(merchant.branches)
      ? (merchant.branches as MerchantBranchInfo[])
      : [],
  };
}

export type StoreProfilePatch = {
  status?: "open" | "busy" | "paused" | "closed";
  busyPrepMinutes?: number;
  defaultPrepMinutes?: number;
  minOrderAmd?: number;
  operatingHours?: Partial<Record<StoreDayKey, StoreHoursWindow>>;
  holidayClosed?: boolean;
  ownerFullName?: string | null;
  ownerIdNumber?: string | null;
  legalName?: string | null;
  storePhone?: string | null;
  managerPhone?: string | null;
  businessEmail?: string | null;
  logoUrl?: string | null;
  coverImageUrl?: string | null;
  averagePrepMinutes?: number | null;
};

export async function updateStoreProfile(patch: StoreProfilePatch): Promise<void> {
  await storeRequest("/v1/merchants/me/store", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
}

export async function deleteStoreAccount(password: string): Promise<void> {
  await storeRequest("/v1/merchants/me/delete-account", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
}

export type DeliveryFeeTier = { maxKm: number; feeAmd: number };

export type MerchantDeliveryZone = {
  branchId: string | null;
  name: string;
  address: string;
  center: { lat: number; lng: number };
  deliveryRadiusKm: number;
  deliveryZonePolygon: {
    type: "Polygon";
    coordinates: [number, number][][];
  } | null;
  deliveryFeeTiers: DeliveryFeeTier[] | null;
};

function parseZone(data: Record<string, unknown>): MerchantDeliveryZone {
  const zone = asRecord(data.deliveryZone);
  const center = asRecord(zone.center);
  const polygonRaw = zone.deliveryZonePolygon;
  const polygon =
    polygonRaw && typeof polygonRaw === "object"
      ? (polygonRaw as MerchantDeliveryZone["deliveryZonePolygon"])
      : null;
  const tiers = Array.isArray(zone.deliveryFeeTiers)
    ? (zone.deliveryFeeTiers as DeliveryFeeTier[])
    : null;
  return {
    branchId: zone.branchId ? String(zone.branchId) : null,
    name: String(zone.name ?? ""),
    address: String(zone.address ?? ""),
    center: {
      lat: num(center.lat) ?? 0,
      lng: num(center.lng) ?? 0,
    },
    deliveryRadiusKm: num(zone.deliveryRadiusKm) ?? 5,
    deliveryZonePolygon: polygon,
    deliveryFeeTiers: tiers,
  };
}

export async function fetchDeliveryZone(
  branchId?: string | null,
): Promise<MerchantDeliveryZone> {
  const query = branchId ? `?branchId=${encodeURIComponent(branchId)}` : "";
  return parseZone(asRecord(await storeRequest(`/v1/merchants/me/delivery-zone${query}`)));
}

export async function updateDeliveryZone(input: {
  branchId?: string | null;
  deliveryRadiusKm: number;
  deliveryZonePolygon: MerchantDeliveryZone["deliveryZonePolygon"];
  deliveryFeeTiers: DeliveryFeeTier[] | null;
}): Promise<void> {
  await storeRequest("/v1/merchants/me/delivery-zone", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...(input.branchId ? { branchId: input.branchId } : {}),
      deliveryRadiusKm: input.deliveryRadiusKm,
      deliveryZonePolygon: input.deliveryZonePolygon,
      deliveryFeeTiers: input.deliveryFeeTiers,
    }),
  });
}
