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
  earningsWeekAmd?: number;
  earningsAllTimeAmd?: number;
  ordersToday: number;
  orders: RestaurantOrder[];
};

export type MerchantDeliveryPricingSettings = {
  deliveryFeeOverrideAmd: number | null;
  deliveryFreeThresholdAmd: number | null;
  deliveryPromoFeeAmd: number | null;
};

export type MerchantDeliveryPricing = {
  vertical: "RESTAURANT" | "MARKET" | "PHARMACY" | "SHOP" | "BEAUTY";
  defaultRule: {
    baseFeeAmd: number;
    includedKm: number;
    perKmAmd: number;
    minOrderAmd: number;
    freeDeliveryThresholdAmd: number | null;
    surgeMultiplier: number;
    maxDeliveryKm: number;
  };
  zones: {
    id: string;
    name: string;
    baseFeeAmd: number;
    includedKm: number;
    perKmAmd: number;
    minOrderAmd: number;
    freeDeliveryThresholdAmd: number | null;
    surgeMultiplier: number;
    maxDeliveryKm: number;
  }[];
  settings: MerchantDeliveryPricingSettings;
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
    ...(typeof data.earningsWeekAmd === "number" &&
    Number.isFinite(data.earningsWeekAmd)
      ? { earningsWeekAmd: data.earningsWeekAmd }
      : {}),
    ...(typeof data.earningsAllTimeAmd === "number" &&
    Number.isFinite(data.earningsAllTimeAmd)
      ? { earningsAllTimeAmd: data.earningsAllTimeAmd }
      : {}),
    ordersToday: data.ordersToday,
    orders: data.orders.map(parseOrder),
  };
}

export async function fetchMerchantDeliveryPricing(): Promise<MerchantDeliveryPricing> {
  const data = record(await request("/v1/merchant/delivery-pricing"), "delivery pricing");
  const rule = record(data.defaultRule, "default delivery rule");
  const settings = record(data.settings, "merchant delivery settings");
  const verticals = ["RESTAURANT", "MARKET", "PHARMACY", "SHOP", "BEAUTY"] as const;
  const validNumber = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0;
  const validNullableAmount = (value: unknown) =>
    value === null || (validNumber(value) && Number.isInteger(value));
  const ruleValid =
    validNumber(rule.baseFeeAmd) &&
    validNumber(rule.includedKm) &&
    validNumber(rule.perKmAmd) &&
    validNumber(rule.minOrderAmd) &&
    (rule.freeDeliveryThresholdAmd === null || validNumber(rule.freeDeliveryThresholdAmd)) &&
    typeof rule.surgeMultiplier === "number" &&
    Number.isFinite(rule.surgeMultiplier) &&
    rule.surgeMultiplier >= 1 &&
    typeof rule.maxDeliveryKm === "number" &&
    Number.isFinite(rule.maxDeliveryKm) &&
    rule.maxDeliveryKm > 0;
  const settingsValid =
    validNullableAmount(settings.deliveryFeeOverrideAmd) &&
    validNullableAmount(settings.deliveryFreeThresholdAmd) &&
    validNullableAmount(settings.deliveryPromoFeeAmd);
  if (
    !verticals.includes(data.vertical as (typeof verticals)[number]) ||
    !ruleValid ||
    !settingsValid ||
    !Array.isArray(data.zones)
  ) {
    throw new Error("Merchant API returned invalid delivery pricing settings.");
  }
  const zones = data.zones.map((item) => {
    const zone = record(item, "delivery zone");
    if (
      typeof zone.id !== "string" ||
      typeof zone.name !== "string" ||
      !validNumber(zone.baseFeeAmd) ||
      !validNumber(zone.includedKm) ||
      !validNumber(zone.perKmAmd) ||
      !validNumber(zone.minOrderAmd) ||
      (zone.freeDeliveryThresholdAmd !== null && !validNumber(zone.freeDeliveryThresholdAmd)) ||
      typeof zone.surgeMultiplier !== "number" ||
      !Number.isFinite(zone.surgeMultiplier) ||
      typeof zone.maxDeliveryKm !== "number" ||
      !Number.isFinite(zone.maxDeliveryKm)
    ) {
      throw new Error("Merchant API returned an invalid delivery zone.");
    }
    return {
      id: zone.id,
      name: zone.name,
      baseFeeAmd: zone.baseFeeAmd as number,
      includedKm: zone.includedKm as number,
      perKmAmd: zone.perKmAmd as number,
      minOrderAmd: zone.minOrderAmd as number,
      freeDeliveryThresholdAmd: zone.freeDeliveryThresholdAmd as number | null,
      surgeMultiplier: zone.surgeMultiplier,
      maxDeliveryKm: zone.maxDeliveryKm,
    };
  });
  return {
    vertical: data.vertical as MerchantDeliveryPricing["vertical"],
    defaultRule: {
      baseFeeAmd: rule.baseFeeAmd as number,
      includedKm: rule.includedKm as number,
      perKmAmd: rule.perKmAmd as number,
      minOrderAmd: rule.minOrderAmd as number,
      freeDeliveryThresholdAmd: rule.freeDeliveryThresholdAmd as number | null,
      surgeMultiplier: rule.surgeMultiplier as number,
      maxDeliveryKm: rule.maxDeliveryKm as number,
    },
    zones,
    settings: {
      deliveryFeeOverrideAmd: settings.deliveryFeeOverrideAmd as number | null,
      deliveryFreeThresholdAmd: settings.deliveryFreeThresholdAmd as number | null,
      deliveryPromoFeeAmd: settings.deliveryPromoFeeAmd as number | null,
    },
  };
}

export async function updateMerchantDeliveryPricing(
  settings: MerchantDeliveryPricingSettings,
): Promise<MerchantDeliveryPricing> {
  await request("/v1/merchant/delivery-pricing", {
    method: "PATCH",
    body: JSON.stringify(settings),
  });
  return fetchMerchantDeliveryPricing();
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

export type MerchantAnalytics = {
  windowDays: number;
  totalOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  cancellationRate: number;
  grossRevenueAmd: number;
  averageOrderValueAmd: number;
  topItems: { name: string; quantity: number; revenueAmd: number }[];
  peakHourUtc: number;
};

export type MerchantFinanceEntry = {
  id: string;
  grossAmd: number;
  commissionAmd: number;
  payoutAmd: number;
  createdAt: string;
  order: { id: string; status: string; createdAt: string } | null;
};

export type MerchantWeeklySettlement = {
  id: string;
  periodStart: string;
  periodEnd: string;
  grossAmd: number;
  commissionAmd: number;
  payoutAmd: number;
  status: string;
};

export type MerchantFinance = {
  lifetime: { grossAmd: number; commissionAmd: number; payoutAmd: number };
  recentEntries: MerchantFinanceEntry[];
  weeklySettlements: MerchantWeeklySettlement[];
  pendingOrders: number;
};

export type MerchantStaffMember = {
  id: string;
  name: string;
  role: string;
  isActive: boolean;
  createdAt: string;
};

export type MerchantPromotion = {
  id: string;
  type: string;
  valuePercent: number | null;
  valueAmd: number | null;
  code: string | null;
  description: string | null;
  startsAt: string;
  endsAt: string | null;
  budgetCapAmd: number | null;
  spentAmd: number;
  isActive: boolean;
  sponsored: boolean;
  createdAt: string;
};

export type MerchantReview = {
  id: string;
  rating: number;
  comment: string | null;
  merchantReply: string | null;
  merchantRepliedAt: string | null;
  createdAt: string;
  orderId: string;
  authorName: string;
};

export type MerchantStoreSettings = {
  status?: "open" | "busy" | "paused" | "closed";
  busyPrepMinutes?: number;
  defaultPrepMinutes?: number;
  minOrderAmd?: number;
  operatingHours?: Record<string, { open: string; close: string }>;
  holidayClosed?: boolean;
};

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function optionalNumber(value: unknown): number | null {
  return finiteNumber(value) ? value : null;
}

export async function fetchMerchantAnalytics(): Promise<MerchantAnalytics> {
  const data = record(await request("/v1/merchants/me/analytics"), "analytics");
  const analytics = record(data.analytics, "analytics payload");
  if (
    !finiteNumber(analytics.grossRevenueAmd) ||
    !finiteNumber(analytics.averageOrderValueAmd) ||
    !Array.isArray(analytics.topItems)
  ) {
    throw new Error("Restaurant API returned invalid analytics.");
  }
  return {
    windowDays: typeof analytics.windowDays === "number" ? analytics.windowDays : 30,
    totalOrders: typeof analytics.totalOrders === "number" ? analytics.totalOrders : 0,
    completedOrders:
      typeof analytics.completedOrders === "number" ? analytics.completedOrders : 0,
    cancelledOrders:
      typeof analytics.cancelledOrders === "number" ? analytics.cancelledOrders : 0,
    cancellationRate: finiteNumber(analytics.cancellationRate) ? analytics.cancellationRate : 0,
    grossRevenueAmd: analytics.grossRevenueAmd,
    averageOrderValueAmd: analytics.averageOrderValueAmd,
    topItems: analytics.topItems.flatMap((item) => {
      const row = record(item, "top item");
      if (typeof row.name !== "string" || !finiteNumber(row.revenueAmd)) return [];
      return [{
        name: row.name,
        quantity: typeof row.quantity === "number" ? row.quantity : 0,
        revenueAmd: row.revenueAmd,
      }];
    }),
    peakHourUtc: typeof analytics.peakHourUtc === "number" ? analytics.peakHourUtc : 0,
  };
}

export async function fetchMerchantFinance(): Promise<MerchantFinance> {
  const data = record(await request("/v1/merchants/me/finance"), "finance");
  const finance = record(data.finance, "finance payload");
  const lifetime = record(finance.lifetime, "lifetime totals");
  if (!Array.isArray(finance.recentEntries) || !Array.isArray(finance.weeklySettlements)) {
    throw new Error("Restaurant API returned invalid finance data.");
  }
  return {
    lifetime: {
      grossAmd: finiteNumber(lifetime.grossAmd) ? lifetime.grossAmd : 0,
      commissionAmd: finiteNumber(lifetime.commissionAmd) ? lifetime.commissionAmd : 0,
      payoutAmd: finiteNumber(lifetime.payoutAmd) ? lifetime.payoutAmd : 0,
    },
    recentEntries: finance.recentEntries.flatMap((entry) => {
      const row = record(entry, "ledger entry");
      if (typeof row.id !== "string" || typeof row.createdAt !== "string") return [];
      const order =
        row.order && typeof row.order === "object" && !Array.isArray(row.order)
          ? (row.order as Record<string, unknown>)
          : null;
      return [{
        id: row.id,
        grossAmd: finiteNumber(row.grossAmd) ? row.grossAmd : 0,
        commissionAmd: finiteNumber(row.commissionAmd) ? row.commissionAmd : 0,
        payoutAmd: finiteNumber(row.payoutAmd) ? row.payoutAmd : 0,
        createdAt: row.createdAt,
        order: order && typeof order.id === "string"
          ? {
              id: order.id,
              status: typeof order.status === "string" ? order.status : "UNKNOWN",
              createdAt: typeof order.createdAt === "string" ? order.createdAt : row.createdAt,
            }
          : null,
      }];
    }),
    weeklySettlements: finance.weeklySettlements.flatMap((settlement) => {
      const row = record(settlement, "weekly settlement");
      if (typeof row.id !== "string") return [];
      return [{
        id: row.id,
        periodStart: typeof row.periodStart === "string" ? row.periodStart : "",
        periodEnd: typeof row.periodEnd === "string" ? row.periodEnd : "",
        grossAmd: finiteNumber(row.grossAmd) ? row.grossAmd : 0,
        commissionAmd: finiteNumber(row.commissionAmd) ? row.commissionAmd : 0,
        payoutAmd: finiteNumber(row.payoutAmd) ? row.payoutAmd : 0,
        status: typeof row.status === "string" ? row.status : "UNKNOWN",
      }];
    }),
    pendingOrders: typeof finance.pendingOrders === "number" ? finance.pendingOrders : 0,
  };
}

export async function fetchMerchantStaff(): Promise<MerchantStaffMember[]> {
  const data = record(await request("/v1/merchants/me/staff"), "staff");
  if (!Array.isArray(data.staff)) {
    throw new Error("Restaurant API returned an invalid staff list.");
  }
  return data.staff.flatMap((member) => {
    const row = record(member, "staff member");
    if (
      typeof row.id !== "string" ||
      typeof row.name !== "string" ||
      typeof row.role !== "string" ||
      typeof row.isActive !== "boolean" ||
      typeof row.createdAt !== "string"
    ) {
      return [];
    }
    return [{
      id: row.id,
      name: row.name,
      role: row.role,
      isActive: row.isActive,
      createdAt: row.createdAt,
    }];
  });
}

export async function addMerchantStaff(input: {
  name: string;
  role: "owner" | "manager" | "kitchen" | "picker";
  pin?: string;
}): Promise<MerchantStaffMember> {
  const data = record(
    await request("/v1/merchants/me/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }),
    "staff member",
  );
  const member = record(data.staff, "staff member");
  return {
    id: String(member.id ?? ""),
    name: String(member.name ?? ""),
    role: String(member.role ?? ""),
    isActive: member.isActive !== false,
    createdAt: String(member.createdAt ?? ""),
  };
}

export async function removeMerchantStaff(staffId: string): Promise<void> {
  await request(`/v1/merchants/me/staff/${encodeURIComponent(staffId)}`, {
    method: "DELETE",
  });
}

export async function fetchMerchantPromotions(): Promise<MerchantPromotion[]> {
  const data = record(await request("/v1/merchants/me/promotions"), "promotions");
  if (!Array.isArray(data.promotions)) {
    throw new Error("Restaurant API returned an invalid promotion list.");
  }
  return data.promotions.flatMap((promotion) => {
    const row = record(promotion, "promotion");
    if (typeof row.id !== "string" || typeof row.type !== "string") return [];
    return [{
      id: row.id,
      type: row.type,
      valuePercent: optionalNumber(row.valuePercent),
      valueAmd: optionalNumber(row.valueAmd),
      code: typeof row.code === "string" ? row.code : null,
      description: typeof row.description === "string" ? row.description : null,
      startsAt: typeof row.startsAt === "string" ? row.startsAt : "",
      endsAt: typeof row.endsAt === "string" ? row.endsAt : null,
      budgetCapAmd: optionalNumber(row.budgetCapAmd),
      spentAmd: finiteNumber(row.spentAmd) ? row.spentAmd : 0,
      isActive: row.isActive !== false,
      sponsored: row.sponsored === true,
      createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
    }];
  });
}

export async function createMerchantPromotion(input: {
  type: "percent" | "fixed" | "free_delivery" | "promo_code" | "bogo";
  valuePercent?: number;
  valueAmd?: number;
  code?: string;
  description?: string;
  startsAt: string;
  endsAt?: string;
  budgetCapAmd?: number;
}): Promise<MerchantPromotion> {
  const data = record(
    await request("/v1/merchants/me/promotions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }),
    "promotion",
  );
  const row = record(data.promotion, "promotion");
  return {
    id: String(row.id ?? ""),
    type: String(row.type ?? ""),
    valuePercent: optionalNumber(row.valuePercent),
    valueAmd: optionalNumber(row.valueAmd),
    code: typeof row.code === "string" ? row.code : null,
    description: typeof row.description === "string" ? row.description : null,
    startsAt: typeof row.startsAt === "string" ? row.startsAt : "",
    endsAt: typeof row.endsAt === "string" ? row.endsAt : null,
    budgetCapAmd: optionalNumber(row.budgetCapAmd),
    spentAmd: finiteNumber(row.spentAmd) ? row.spentAmd : 0,
    isActive: row.isActive !== false,
    sponsored: row.sponsored === true,
    createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
  };
}

export async function setMerchantPromotionActive(
  promotionId: string,
  isActive: boolean,
): Promise<void> {
  await request(
    `/v1/merchants/me/promotions/${encodeURIComponent(promotionId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive }),
    },
  );
}

export async function setMerchantPromotionSponsored(
  promotionId: string,
  sponsored: boolean,
): Promise<void> {
  await request(
    `/v1/merchants/me/promotions/${encodeURIComponent(promotionId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sponsored }),
    },
  );
}

export type PartnerSupportTicket = {
  id: string;
  referenceId?: string;
  subject: string;
  status: string;
  resolution: string | null;
  resolvedAt: string | null;
  createdAt: string;
};

export async function fetchPartnerSupportTickets(): Promise<PartnerSupportTicket[]> {
  const data = record(await request("/v1/partner/support/tickets"), "support tickets");
  if (!Array.isArray(data.tickets)) {
    throw new Error("Partner API returned an invalid ticket list.");
  }
  return data.tickets.flatMap((ticket) => {
    const row = record(ticket, "support ticket");
    if (typeof row.id !== "string" || typeof row.subject !== "string") return [];
    return [{
      id: row.id,
      referenceId: typeof row.referenceId === "string" ? row.referenceId : undefined,
      subject: row.subject,
      status: typeof row.status === "string" ? row.status : "OPEN",
      resolution: typeof row.resolution === "string" ? row.resolution : null,
      resolvedAt: typeof row.resolvedAt === "string" ? row.resolvedAt : null,
      createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
    }];
  });
}

export async function createPartnerSupportTicket(input: {
  subject: string;
  message: string;
}): Promise<PartnerSupportTicket> {
  const data = record(
    await request("/v1/partner/support/tickets", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-idempotency-key": `ticket-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      },
      body: JSON.stringify(input),
    }),
    "support ticket",
  );
  const row = record(data.ticket, "support ticket");
  return {
    id: String(row.id ?? ""),
    referenceId: typeof row.referenceId === "string" ? row.referenceId : undefined,
    subject: String(row.subject ?? ""),
    status: typeof row.status === "string" ? row.status : "OPEN",
    resolution: null,
    resolvedAt: null,
    createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
  };
}

export async function fetchMerchantReviews(): Promise<MerchantReview[]> {
  const data = record(await request("/v1/merchants/me/reviews"), "reviews");
  if (!Array.isArray(data.reviews)) {
    throw new Error("Restaurant API returned an invalid review list.");
  }
  return data.reviews.flatMap((review) => {
    const row = record(review, "review");
    if (typeof row.id !== "string" || typeof row.rating !== "number") return [];
    const author =
      row.author && typeof row.author === "object" && !Array.isArray(row.author)
        ? (row.author as Record<string, unknown>)
        : null;
    const authorName = [author?.firstName, author?.lastName]
      .filter((part): part is string => typeof part === "string" && part.length > 0)
      .join(" ");
    return [{
      id: row.id,
      rating: row.rating,
      comment: typeof row.comment === "string" ? row.comment : null,
      merchantReply: typeof row.merchantReply === "string" ? row.merchantReply : null,
      merchantRepliedAt:
        typeof row.merchantRepliedAt === "string" ? row.merchantRepliedAt : null,
      createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
      orderId: typeof row.orderId === "string" ? row.orderId : "",
      authorName: authorName || "Customer",
    }];
  });
}

export async function replyToMerchantReview(
  reviewId: string,
  reply: string,
): Promise<void> {
  await request(
    `/v1/merchants/me/reviews/${encodeURIComponent(reviewId)}/reply`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reply }),
    },
  );
}

export async function updateMerchantStoreSettings(
  settings: MerchantStoreSettings,
): Promise<MerchantStoreSettings> {
  const data = record(
    await request("/v1/merchants/me/store", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    }),
    "store settings",
  );
  return (data.storeSettings ?? {}) as MerchantStoreSettings;
}
