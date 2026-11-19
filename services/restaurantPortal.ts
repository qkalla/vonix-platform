import {
  getPartnerAccessToken,
  partnerAuthenticatedFetch,
} from "@/services/partnerOnboarding";
import { getApiBaseUrl } from "@/config";

export type RestaurantOrder = {
  id: string;
  status: "incoming" | "preparing" | "ready" | "picked_up";
  isOnHold: boolean;
  canCancel: boolean;
  canEdit: boolean;
  pendingRefundAmd: number;
  itemSummary: string;
  lines: {
    id: string;
    catalogItemId?: string;
    name: string;
    quantity: number;
    unitPriceAmd: number;
  }[];
  receiptLines: { label: string; amountAmd: number }[];
  totalAmd: number;
  deliveryAddress: string;
  notes?: string;
  createdAt: string;
  pickupVerificationPayload?: string;
};

export type MerchantEditableItem = {
  id: string;
  name: string;
  priceAmd: number;
  available: boolean;
  hasRequiredOptions: boolean;
};

export type RestaurantDashboard = {
  restaurantName: string;
  online: boolean;
  verificationStatus: "UNVERIFIED" | "PENDING_REVIEW" | "VERIFIED" | "REJECTED";
  verificationBadges: {
    businessLicense: "NOT_SUBMITTED" | "PENDING" | "APPROVED" | "REJECTED";
    taxRegistration: "NOT_SUBMITTED" | "PENDING" | "APPROVED" | "REJECTED";
    healthPermit: "NOT_SUBMITTED" | "PENDING" | "APPROVED" | "REJECTED";
    ownerId: "NOT_SUBMITTED" | "PENDING" | "APPROVED" | "REJECTED";
  };
  earningsTodayAmd: number;
  ordersToday: number;
  orders: RestaurantOrder[];
};

function url(path: string): string {
  return `${getApiBaseUrl("Restaurant portal")}${path}`;
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Restaurant API returned an invalid ${label}.`);
  }
  return value as Record<string, unknown>;
}

async function request(path: string, init: RequestInit = {}) {
  const token = await getPartnerAccessToken();
  if (!token) throw new Error("Sign in as a restaurant partner to continue.");
  const response = await partnerAuthenticatedFetch(url(path), {
    ...init,
    headers: {
      ...Object.fromEntries(new Headers(init.headers).entries()),
      Authorization: `Bearer ${token}`,
    },
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const apiError =
      typeof body === "object" &&
      body !== null &&
      "message" in body &&
      typeof body.message === "string"
        ? body.message
        : `Restaurant API returned ${response.status}.`;
    throw new Error(apiError);
  }
  return response.json() as Promise<unknown>;
}

function parseOrder(value: unknown): RestaurantOrder {
  const data = record(value, "order");
  const lines = Array.isArray(data.lines) ? data.lines : null;
  const receiptLines = Array.isArray(data.receiptLines) ? data.receiptLines : null;
  if (
    typeof data.id !== "string" ||
    !["incoming", "preparing", "ready", "picked_up"].includes(String(data.status)) ||
    typeof data.isOnHold !== "boolean" ||
    typeof data.canCancel !== "boolean" ||
    typeof data.canEdit !== "boolean" ||
    typeof data.pendingRefundAmd !== "number" ||
    !Number.isFinite(data.pendingRefundAmd) ||
    typeof data.itemSummary !== "string" ||
    !lines ||
    !lines.every((line) =>
      typeof line === "object" &&
      line !== null &&
      "id" in line &&
      typeof line.id === "string" &&
      "unitPriceAmd" in line &&
      typeof line.unitPriceAmd === "number" &&
      Number.isFinite(line.unitPriceAmd) &&
      (!("catalogItemId" in line) ||
        typeof line.catalogItemId === "string" ||
        line.catalogItemId === null) &&
      "name" in line &&
      typeof line.name === "string" &&
      "quantity" in line &&
      typeof line.quantity === "number" &&
      Number.isInteger(line.quantity) &&
      line.quantity >= 0
    ) ||
    !receiptLines ||
    !receiptLines.every((line) =>
      typeof line === "object" &&
      line !== null &&
      "label" in line &&
      typeof line.label === "string" &&
      "amountAmd" in line &&
      typeof line.amountAmd === "number" &&
      Number.isFinite(line.amountAmd)
    ) ||
    typeof data.deliveryAddress !== "string" ||
    typeof data.totalAmd !== "number" ||
    !Number.isFinite(data.totalAmd) ||
    data.totalAmd < 0 ||
    typeof data.createdAt !== "string" ||
    !Number.isFinite(Date.parse(data.createdAt)) ||
    (data.pickupVerificationPayload !== undefined &&
      typeof data.pickupVerificationPayload !== "string")
  ) {
    throw new Error("Restaurant API returned an invalid order.");
  }
  return {
    id: data.id,
    status: data.status as RestaurantOrder["status"],
    isOnHold: data.isOnHold,
    canCancel: data.canCancel,
    canEdit: data.canEdit,
    pendingRefundAmd: data.pendingRefundAmd,
    itemSummary: data.itemSummary,
    lines: lines.map((line) => ({
      id: line.id as string,
      ...(typeof line.catalogItemId === "string" ? { catalogItemId: line.catalogItemId } : {}),
      name: line.name as string,
      quantity: line.quantity as number,
      unitPriceAmd: line.unitPriceAmd as number,
    })),
    receiptLines: receiptLines.map((line) => ({
      label: line.label as string,
      amountAmd: line.amountAmd as number,
    })),
    deliveryAddress: data.deliveryAddress,
    totalAmd: data.totalAmd,
    ...(typeof data.notes === "string" ? { notes: data.notes } : {}),
    createdAt: data.createdAt,
    ...(typeof data.pickupVerificationPayload === "string"
      ? { pickupVerificationPayload: data.pickupVerificationPayload }
      : {}),
  };
}

export async function fetchRestaurantDashboard(): Promise<RestaurantDashboard> {
  const data = record(await request("/v1/merchants/me/dashboard"), "dashboard");
  const verificationStatuses = [
    "UNVERIFIED",
    "PENDING_REVIEW",
    "VERIFIED",
    "REJECTED",
  ] as const;
  const badgeStatuses = ["NOT_SUBMITTED", "PENDING", "APPROVED", "REJECTED"] as const;
  const verificationBadges = record(data.verificationBadges, "verification badges");
  if (
    typeof data.restaurantName !== "string" ||
    typeof data.online !== "boolean" ||
    typeof data.earningsTodayAmd !== "number" ||
    !Number.isFinite(data.earningsTodayAmd) ||
    typeof data.ordersToday !== "number" ||
    !Number.isInteger(data.ordersToday) ||
    !Array.isArray(data.orders)
    || !verificationStatuses.includes(
      data.verificationStatus as (typeof verificationStatuses)[number],
    )
    || !badgeStatuses.includes(
      verificationBadges.businessLicense as (typeof badgeStatuses)[number],
    )
    || !badgeStatuses.includes(
      verificationBadges.taxRegistration as (typeof badgeStatuses)[number],
    )
    || !badgeStatuses.includes(
      verificationBadges.healthPermit as (typeof badgeStatuses)[number],
    )
    || !badgeStatuses.includes(
      verificationBadges.ownerId as (typeof badgeStatuses)[number],
    )
  ) {
    throw new Error("Restaurant API returned an invalid dashboard.");
  }
  return {
    restaurantName: data.restaurantName,
    online: data.online,
    verificationStatus:
      data.verificationStatus as RestaurantDashboard["verificationStatus"],
    verificationBadges: {
      businessLicense:
        verificationBadges.businessLicense as RestaurantDashboard["verificationBadges"]["businessLicense"],
      taxRegistration:
        verificationBadges.taxRegistration as RestaurantDashboard["verificationBadges"]["taxRegistration"],
      healthPermit:
        verificationBadges.healthPermit as RestaurantDashboard["verificationBadges"]["healthPermit"],
      ownerId:
        verificationBadges.ownerId as RestaurantDashboard["verificationBadges"]["ownerId"],
    },
    earningsTodayAmd: data.earningsTodayAmd,
    ordersToday: data.ordersToday,
    orders: data.orders.map(parseOrder),
  };
}

export async function fetchMerchantEditableItems(): Promise<MerchantEditableItem[]> {
  const data = record(await request("/v1/merchants/me/catalog"), "merchant catalog");
  if (!Array.isArray(data.sections)) {
    throw new Error("Restaurant API returned an invalid merchant catalog.");
  }
  return data.sections.flatMap((sectionValue) => {
    const section = record(sectionValue, "catalog section");
    if (!Array.isArray(section.items)) {
      throw new Error("Restaurant API returned an invalid catalog section.");
    }
    return section.items.map((itemValue) => {
      const item = record(itemValue, "catalog item");
      if (
        typeof item.id !== "string" ||
        typeof item.name !== "string" ||
        typeof item.priceAmd !== "number" ||
        !Number.isSafeInteger(item.priceAmd) ||
        typeof item.available !== "boolean" ||
        !Array.isArray(item.optionGroups)
      ) {
        throw new Error("Restaurant API returned an invalid catalog item.");
      }
      return {
        id: item.id,
        name: item.name,
        priceAmd: item.priceAmd,
        available: item.available,
        hasRequiredOptions: item.optionGroups.some((groupValue) => {
          const group = record(groupValue, "catalog option group");
          return group.required === true ||
            (typeof group.minSelections === "number" && group.minSelections > 0);
        }),
      };
    });
  });
}

export async function setRestaurantAvailability(online: boolean): Promise<boolean> {
  const data = record(
    await request("/v1/merchants/me/availability", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ acceptsOrders: online }),
    }),
    "availability",
  );
  if (typeof data.acceptsOrders !== "boolean") {
    throw new Error("Restaurant API returned an invalid availability status.");
  }
  return data.acceptsOrders;
}

export async function updateRestaurantOrder(
  orderId: string,
  action: "accept" | "ready",
  prepMinutes?: number,
): Promise<RestaurantOrder> {
  if (
    action === "accept" &&
    (typeof prepMinutes !== "number" ||
      !Number.isInteger(prepMinutes) ||
      prepMinutes < 5 ||
      prepMinutes > 120)
  ) {
    throw new Error("Choose a preparation time between 5 and 120 minutes.");
  }
  return parseOrder(
    await request(
      `/v1/merchants/me/orders/${encodeURIComponent(orderId)}/${action}`,
      {
        method: "POST",
        ...(action === "accept"
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ prepMinutes }),
            }
          : {}),
      },
    ),
  );
}

export async function controlRestaurantOrder(
  orderId: string,
  action: "hold" | "resume",
): Promise<void> {
  const data = record(
    await request(`/v1/merchants/me/orders/${encodeURIComponent(orderId)}/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }),
    "order control",
  );
  if (typeof data.isOnHold !== "boolean") {
    throw new Error("Restaurant API returned an invalid order control state.");
  }
}

export async function editRestaurantOrder(
  orderId: string,
  input: {
    items: { itemId: string; quantity: number }[];
    additions?: { catalogItemId: string; quantity: number }[];
    notes: string;
  },
): Promise<void> {
  parseOrder(await request(`/v1/merchants/me/orders/${encodeURIComponent(orderId)}/edit`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  }));
}

export async function cancelRestaurantOrder(orderId: string): Promise<void> {
  const data = record(
    await request(`/v1/merchants/me/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }),
    "order cancellation",
  );
  if (data.status !== "CANCELLED") {
    throw new Error("Restaurant API did not confirm the order cancellation.");
  }
}
