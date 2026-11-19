import { api } from "@/services/api";
import type { AppLanguage } from "@/services/language";
import type { DynamicGeoPoint } from "@/type";

export type AssistantCatalogItem = {
  menuItemId: string;
  name: string;
  quantity: number;
  unitPriceAmd: number;
  lineTotalAmd: number;
  selectedAddons: [];
};

export type AssistantCatalogResult = {
  merchant: {
    id: string;
    name: string;
    category: string;
    address: string;
    location: DynamicGeoPoint;
  };
  items: AssistantCatalogItem[];
  subtotalAmd: number;
  distanceMeters: number;
  currency: "AMD";
  languageCode: AppLanguage;
  checkout: { ready: true; quoteRequired: true };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

export function parseAssistantCatalogResult(
  value: unknown,
  language: AppLanguage,
): AssistantCatalogResult {
  if (!isRecord(value)) {
    throw new Error("The assistant returned an invalid catalog response.");
  }
  const merchant = value.merchant;
  if (!isRecord(merchant)) {
    throw new Error("The assistant returned an invalid catalog response.");
  }
  const location = merchant.location;
  if (!isRecord(location)) {
    throw new Error("The assistant returned an invalid catalog response.");
  }
  const latitude = location.lat;
  const longitude = location.lng;
  if (
    typeof merchant.id !== "string" ||
    !merchant.id ||
    typeof merchant.name !== "string" ||
    !merchant.name ||
    typeof merchant.category !== "string" ||
    typeof merchant.address !== "string" ||
    !isFiniteNumber(latitude) ||
    !isFiniteNumber(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180 ||
    !Array.isArray(value.items) ||
    value.items.length === 0 ||
    value.items.length > 20 ||
    !isSafeInteger(value.subtotalAmd) ||
    !isFiniteNumber(value.distanceMeters) ||
    value.distanceMeters < 0 ||
    value.currency !== "AMD" ||
    value.languageCode !== language ||
    !isRecord(value.checkout) ||
    value.checkout.ready !== true ||
    value.checkout.quoteRequired !== true
  ) {
    throw new Error("The assistant returned an invalid catalog response.");
  }
  const items = value.items.map((item): AssistantCatalogItem => {
    if (
      !isRecord(item) ||
      typeof item.menuItemId !== "string" ||
      !item.menuItemId ||
      typeof item.name !== "string" ||
      !item.name ||
      !isSafeInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 99 ||
      !isSafeInteger(item.unitPriceAmd) ||
      item.unitPriceAmd < 0 ||
      !isSafeInteger(item.lineTotalAmd) ||
      item.lineTotalAmd !== item.quantity * item.unitPriceAmd ||
      !Array.isArray(item.selectedAddons) ||
      item.selectedAddons.length !== 0
    ) {
      throw new Error("The assistant returned an invalid catalog item.");
    }
    return {
      menuItemId: item.menuItemId,
      name: item.name,
      quantity: item.quantity,
      unitPriceAmd: item.unitPriceAmd,
      lineTotalAmd: item.lineTotalAmd,
      selectedAddons: [],
    };
  });
  if (items.reduce((sum, item) => sum + item.lineTotalAmd, 0) !== value.subtotalAmd) {
    throw new Error("The assistant returned an inconsistent basket total.");
  }
  return {
    merchant: {
      id: merchant.id,
      name: merchant.name,
      category: merchant.category,
      address: merchant.address,
      location: { lat: latitude, lng: longitude },
    },
    items,
    subtotalAmd: value.subtotalAmd,
    distanceMeters: value.distanceMeters,
    currency: "AMD",
    languageCode: language,
    checkout: { ready: true, quoteRequired: true },
  };
}

export async function queryAssistantCatalog({
  text,
  language,
  location,
  signal,
}: {
  text: string;
  language: AppLanguage;
  location?: DynamicGeoPoint;
  signal?: AbortSignal;
}): Promise<AssistantCatalogResult> {
  const normalizedText = text.trim();
  if (normalizedText.length < 3 || normalizedText.length > 1_000) {
    throw new Error("Enter a shopping request between 3 and 1,000 characters.");
  }
  if (
    location &&
    (!Number.isFinite(location.lat) ||
      !Number.isFinite(location.lng) ||
      location.lat < -90 ||
      location.lat > 90 ||
      location.lng < -180 ||
      location.lng > 180)
  ) {
    throw new Error("The delivery location is invalid.");
  }
  const response = await api.post<unknown>(
    "/assistant/query",
    {
      text: normalizedText,
      languageCode: language,
      ...(location ? { location } : {}),
    },
    { signal },
  );
  return parseAssistantCatalogResult(response, language);
}
