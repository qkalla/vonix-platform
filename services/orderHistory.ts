import { api } from "@/services/api";
import type { ServiceType, TripHistoryItem } from "@/type";

const SERVICE_BY_ORDER_TYPE: Record<string, ServiceType> = {
  RIDE: "taxi",
  EXPRESS_MOPED: "moped",
  CARGO: "cargo",
};

const TERMINAL_STATUSES = new Set(["COMPLETED", "DELIVERED"]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export async function fetchServerTripHistory(
  limit = 50,
): Promise<TripHistoryItem[]> {
  const response = asRecord(
    await api.get<unknown>(`/orders/history?limit=${limit}`),
  );
  const orders = response?.orders;
  if (!Array.isArray(orders)) {
    throw new Error("Order history response is invalid.");
  }
  const trips: TripHistoryItem[] = [];
  for (const value of orders) {
    const order = asRecord(value);
    if (!order) continue;
    const service =
      typeof order.type === "string"
        ? SERVICE_BY_ORDER_TYPE[order.type]
        : undefined;
    const status = typeof order.status === "string" ? order.status : "";
    const completedAt =
      typeof order.completedAt === "string" ? order.completedAt : null;
    const pickupLatitude = asFiniteNumber(order.pickupLatitude);
    const pickupLongitude = asFiniteNumber(order.pickupLongitude);
    const dropoffLatitude = asFiniteNumber(order.dropoffLatitude);
    const dropoffLongitude = asFiniteNumber(order.dropoffLongitude);
    const fareAmd = asFiniteNumber(order.fareAmd);
    if (
      typeof order.id !== "string" ||
      !service ||
      !TERMINAL_STATUSES.has(status) ||
      !completedAt ||
      !Number.isFinite(Date.parse(completedAt)) ||
      pickupLatitude === null ||
      pickupLongitude === null ||
      dropoffLatitude === null ||
      dropoffLongitude === null ||
      fareAmd === null ||
      !Number.isSafeInteger(fareAmd) ||
      fareAmd < 0 ||
      typeof order.pickupLabel !== "string" ||
      typeof order.dropoffLabel !== "string"
    ) {
      continue;
    }
    trips.push({
      requestId: order.id,
      status: "completed",
      service,
      origin: {
        description: order.pickupLabel,
        location: { lat: pickupLatitude, lng: pickupLongitude },
      },
      destination: {
        description: order.dropoffLabel,
        location: { lat: dropoffLatitude, lng: dropoffLongitude },
      },
      fareAmd,
      completedAt,
    });
  }
  return trips;
}

export type UnifiedHistoryKind = "ride" | "store";

export type UnifiedHistoryEntry = {
  id: string;
  kind: UnifiedHistoryKind;
  service: ServiceType | null;
  storeCategory: string | null;
  merchantName: string | null;
  originLabel: string;
  destinationLabel: string;
  status: string;
  storeStatus: string | null;
  fareAmd: number;
  timestamp: string;
};

const STORE_ORDER_TYPES = new Set([
  "FOOD_DELIVERY",
  "GROCERY_PICKUP",
  "PHARMA_PRESCRIPTION",
]);

const HISTORY_STATUSES = new Set(["COMPLETED", "DELIVERED", "CANCELLED"]);

export async function fetchUnifiedOrderHistory(
  limit = 50,
): Promise<UnifiedHistoryEntry[]> {
  const response = asRecord(
    await api.get<unknown>(`/orders/history?limit=${limit}`),
  );
  const orders = response?.orders;
  if (!Array.isArray(orders)) {
    throw new Error("Order history response is invalid.");
  }
  const entries: UnifiedHistoryEntry[] = [];
  for (const value of orders) {
    const order = asRecord(value);
    if (!order) continue;
    const type = typeof order.type === "string" ? order.type : "";
    const status = typeof order.status === "string" ? order.status : "";
    if (!HISTORY_STATUSES.has(status)) continue;
    const fareAmd = asFiniteNumber(order.fareAmd);
    const completedAt =
      typeof order.completedAt === "string" ? order.completedAt : null;
    const updatedAt =
      typeof order.updatedAt === "string" ? order.updatedAt : null;
    const timestamp = completedAt ?? updatedAt;
    if (
      typeof order.id !== "string" ||
      fareAmd === null ||
      !Number.isSafeInteger(fareAmd) ||
      fareAmd < 0 ||
      !timestamp ||
      !Number.isFinite(Date.parse(timestamp))
    ) {
      continue;
    }
    const merchant = asRecord(order.merchant);
    const merchantName =
      merchant && typeof merchant.businessName === "string"
        ? merchant.businessName
        : null;
    const merchantCategory =
      merchant && typeof merchant.category === "string"
        ? merchant.category
        : null;
    const isStore = STORE_ORDER_TYPES.has(type);
    const service =
      typeof order.type === "string"
        ? SERVICE_BY_ORDER_TYPE[order.type]
        : undefined;
    if (!isStore && !service) continue;
    entries.push({
      id: order.id,
      kind: isStore ? "store" : "ride",
      service: service ?? null,
      storeCategory: merchantCategory,
      merchantName,
      originLabel:
        typeof order.pickupLabel === "string" ? order.pickupLabel : "",
      destinationLabel:
        typeof order.dropoffLabel === "string" ? order.dropoffLabel : "",
      status,
      storeStatus:
        typeof order.storeStatus === "string" ? order.storeStatus : null,
      fareAmd,
      timestamp,
    });
  }
  return entries.sort(
    (left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp),
  );
}
