import { File } from "expo-file-system";
import { getApiBaseUrl } from "@/config";
import {
  getPartnerAccessToken,
  partnerAuthenticatedFetch,
} from "@/services/partnerOnboarding";

export type KitchenOrderStatus =
  | "incoming"
  | "preparing"
  | "ready"
  | "picked_up"
  | "delivered";

export class RestaurantServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "RestaurantServiceError";
  }
}

export type KitchenOrderLine = {
  id?: string;
  catalogItemId?: string;
  name: string;
  quantity: number;
  unitPriceAmd: number;
  options: string[];
  availability?: "AVAILABLE" | "OUT_OF_STOCK";
  specialRequest?: string;
};

export type CourierPosition = {
  latitude: number;
  longitude: number;
  updatedAt: string;
};

export type PickupPosition = {
  latitude: number;
  longitude: number;
};

export type KitchenOrder = {
  id: string;
  status: KitchenOrderStatus;
  isOnHold?: boolean;
  canEdit: boolean;
  canCancel: boolean;
  pendingRefundAmd: number;
  receiptLines: { label: string; amountAmd: number }[];
  lines: KitchenOrderLine[];
  totalAmd: number;
  deliveryAddress: string;
  notes?: string;
  createdAt: string;
  prepMinutes: number | null;
  courierName: string | null;
  courierEtaMinutes: number | null;
  courierPosition: CourierPosition | null;
  pickupPosition: PickupPosition | null;
  courierAssigned: boolean;
  courierDispatchCalls: number;
  dispatchScheduledAt: string | null;
  handoverRequired: boolean;
  pickupVerificationPayload?: string;
};

export type KitchenDashboard = {
  restaurantName: string;
  online: boolean;
  verificationStatus: "UNVERIFIED" | "PENDING_REVIEW" | "VERIFIED" | "REJECTED";
  verificationBadges: {
    businessLicense: "NOT_SUBMITTED" | "PENDING" | "APPROVED" | "REJECTED";
    healthPermit: "NOT_SUBMITTED" | "PENDING" | "APPROVED" | "REJECTED";
  };
  earningsTodayAmd: number;
  earningsWeekAmd?: number;
  earningsAllTimeAmd?: number;
  ordersToday: number;
  orders: KitchenOrder[];
};

export type MenuOption = {
  id?: string;
  label: string;
  priceAmd: number;
};

export type MenuOptionGroup = {
  id?: string;
  label: string;
  required: boolean;
  minSelections: number;
  maxSelections: number;
  options: MenuOption[];
};

export type MenuSection = {
  id: string;
  name: string;
  sortOrder: number;
  items: MenuItem[];
};

export type MerchantBranch = {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  isActive: boolean;
  district?: string | null;
  resolvedAddress?: string | null;
  operatingHours?: Record<string, { open: string; close: string }> | null;
  openStatus?: string;
  openNow?: boolean;
  itemAvailability?: Record<
    string,
    { available?: boolean; stock?: number | null }
  > | null;
};

export type MenuItem = {
  id: string;
  sectionId: string;
  name: string;
  description: string;
  priceAmd: number;
  available: boolean;
  requiresPrescription: boolean;
  sku?: string | null;
  barcode?: string | null;
  weightGrams?: number | null;
  photoUrl: string | null;
  optionGroups: MenuOptionGroup[];
  spiceLevel: 0 | 1 | 2 | 3;
  updatedAt: string;
};

export type RestaurantRegistration = {
  legalName: string;
  taxId: string;
  bankIban: string;
  address: string;
  latitude: number;
  longitude: number;
  foodSafetyCertificateUri: string;
  businessRegistrationUri: string;
  taxRegistrationUri: string;
  ownerIdUri: string;
};

export type RestaurantBusinessStatus = "not_started" | "pending" | "approved" | "rejected";
export type RestaurantBusinessVerification = {
  accountId: string;
  status: RestaurantBusinessStatus;
  reason?: string;
  organization?: MerchantOrganization | null;
};
export type MerchantOrganizationCategory =
  | "FOOD"
  | "GROCERY"
  | "PHARMACY"
  | "SHOP"
  | "BEAUTY";
export type MerchantOrganization = {
  id: string;
  businessName: string;
  category: MerchantOrganizationCategory;
  address: string;
  latitude: number;
  longitude: number;
  shopActivity: string | null;
};
export type MerchantOrganizationInput = {
  businessName: string;
  category: MerchantOrganizationCategory;
  address: string;
  latitude: number;
  longitude: number;
  shopActivity?: string;
};

export type MenuItemInput = {
  sectionId: string;
  catalogCategory?: "FOOD" | "GROCERY" | "SHOP" | "PHARMACY" | "BEAUTY";
  name: string;
  description: string;
  priceAmd: number;
  requiresPrescription?: boolean;
  sku?: string;
  barcode?: string;
  weightGrams?: number;
  isInStock?: boolean;
  photoUrl?: string;
  optionGroups: MenuOptionGroup[];
  spiceLevel: 0 | 1 | 2 | 3;
};

export type RestaurantEvent =
  | { type: "order.created"; order: KitchenOrder }
  | { type: "order.updated"; order: KitchenOrder }
  | { type: "restaurant.availability"; online: boolean };

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Restaurant service returned an invalid ${label}.`);
  }
  return value as Record<string, unknown>;
}

function validString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function nonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function validDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function imageUrl(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") throw new Error("Restaurant service returned an invalid photo URL.");
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("Restaurant service returned an invalid photo URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Restaurant photo URLs must use HTTPS.");
  }
  return parsed.toString();
}

function parseOptionGroup(value: unknown): MenuOptionGroup {
  const data = record(value, "menu option group");
  if (
    !validString(data.label) ||
    typeof data.required !== "boolean" ||
    !Number.isInteger(data.minSelections) ||
    !Number.isInteger(data.maxSelections) ||
    (data.minSelections as number) < 0 ||
    (data.maxSelections as number) < (data.minSelections as number) ||
    !Array.isArray(data.options)
  ) {
    throw new Error("Restaurant service returned an invalid menu option group.");
  }
  const options = data.options.map((value): MenuOption => {
    const option = record(value, "menu option");
    if (!validString(option.label) || !nonNegative(option.priceAmd)) {
      throw new Error("Restaurant service returned an invalid menu option.");
    }
    return {
      ...(validString(option.id) ? { id: option.id } : {}),
      label: option.label.trim(),
      priceAmd: option.priceAmd,
    };
  });
  if ((data.maxSelections as number) > options.length) {
    throw new Error("Menu option selection limit exceeds available options.");
  }
  return {
    ...(validString(data.id) ? { id: data.id } : {}),
    label: data.label.trim(),
    required: data.required,
    minSelections: data.minSelections as number,
    maxSelections: data.maxSelections as number,
    options,
  };
}

function parseMenuItem(value: unknown): MenuItem {
  const data = record(value, "menu item");
  if (
    !validString(data.id) ||
    !validString(data.sectionId) ||
    !validString(data.name) ||
    typeof data.description !== "string" ||
    !nonNegative(data.priceAmd) ||
    typeof data.available !== "boolean" ||
    (data.requiresPrescription !== undefined &&
      typeof data.requiresPrescription !== "boolean") ||
    !Array.isArray(data.optionGroups) ||
    !Number.isInteger(data.spiceLevel) ||
    (data.spiceLevel as number) < 0 ||
    (data.spiceLevel as number) > 3 ||
    !validDate(data.updatedAt)
  ) {
    throw new Error("Restaurant service returned an invalid menu item.");
  }
  return {
    id: data.id,
    sectionId: data.sectionId,
    name: data.name.trim(),
    description: data.description,
    priceAmd: data.priceAmd,
    available: data.available,
    requiresPrescription: data.requiresPrescription === true,
    ...(typeof data.sku === "string" && data.sku ? { sku: data.sku } : {}),
    ...(typeof data.barcode === "string" && data.barcode ? { barcode: data.barcode } : {}),
    ...(Number.isInteger(data.weightGrams) ? { weightGrams: data.weightGrams as number } : {}),
    photoUrl: imageUrl(data.photoUrl),
    optionGroups: data.optionGroups.map(parseOptionGroup),
    spiceLevel: data.spiceLevel as MenuItem["spiceLevel"],
    updatedAt: data.updatedAt,
  };
}

function parseSection(value: unknown): MenuSection {
  const data = record(value, "menu section");
  if (
    !validString(data.id) ||
    !validString(data.name) ||
    !Number.isInteger(data.sortOrder) ||
    !Array.isArray(data.items)
  ) {
    throw new Error("Restaurant service returned an invalid menu section.");
  }
  return {
    id: data.id,
    name: data.name.trim(),
    sortOrder: data.sortOrder as number,
    items: data.items.map(parseMenuItem),
  };
}

function parseReceiptLines(value: unknown[]): { label: string; amountAmd: number }[] {
  return value.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return [];
    const data = entry as Record<string, unknown>;
    if (!validString(data.label) || !nonNegative(data.amountAmd)) return [];
    return [{ label: data.label, amountAmd: data.amountAmd }];
  });
}

function parseLine(value: unknown): KitchenOrderLine {
  const data = record(value, "order item");
  if (
    !validString(data.name) ||
    !Number.isInteger(data.quantity) ||
    (data.quantity as number) < 1 ||
    (data.id !== undefined && !validString(data.id)) ||
    (data.catalogItemId !== undefined && !validString(data.catalogItemId)) ||
    (data.unitPriceAmd !== undefined && !nonNegative(data.unitPriceAmd)) ||
    (data.availability !== undefined &&
      data.availability !== "AVAILABLE" &&
      data.availability !== "OUT_OF_STOCK") ||
    !Array.isArray(data.options) ||
    data.options.some((option) => typeof option !== "string")
  ) {
    throw new Error("Restaurant service returned an invalid order item.");
  }
  return {
    ...(typeof data.id === "string" ? { id: data.id } : {}),
    ...(typeof data.catalogItemId === "string" ? { catalogItemId: data.catalogItemId } : {}),
    name: data.name,
    quantity: data.quantity as number,
    unitPriceAmd: nonNegative(data.unitPriceAmd) ? data.unitPriceAmd : 0,
    options: data.options as string[],
    ...(data.availability === "AVAILABLE" ||
    data.availability === "OUT_OF_STOCK"
      ? { availability: data.availability }
      : {}),
    ...(typeof data.specialRequest === "string"
      ? { specialRequest: data.specialRequest }
      : {}),
  };
}

function parseCourierPosition(value: unknown): CourierPosition | null {
  if (value === null || value === undefined) return null;
  const data = record(value, "courier position");
  if (
    typeof data.latitude !== "number" ||
    typeof data.longitude !== "number" ||
    !Number.isFinite(data.latitude) ||
    !Number.isFinite(data.longitude) ||
    data.latitude < -90 ||
    data.latitude > 90 ||
    data.longitude < -180 ||
    data.longitude > 180 ||
    !validDate(data.updatedAt)
  ) {
    throw new Error("Restaurant service returned an invalid courier position.");
  }
  return {
    latitude: data.latitude,
    longitude: data.longitude,
    updatedAt: data.updatedAt,
  };
}

function parsePickupPosition(value: unknown): PickupPosition | null {
  if (value === null || value === undefined) return null;
  const data = record(value, "pickup position");
  if (
    typeof data.latitude !== "number" ||
    typeof data.longitude !== "number" ||
    !Number.isFinite(data.latitude) ||
    !Number.isFinite(data.longitude) ||
    data.latitude < -90 ||
    data.latitude > 90 ||
    data.longitude < -180 ||
    data.longitude > 180
  ) {
    throw new Error("Restaurant service returned an invalid pickup position.");
  }
  return { latitude: data.latitude, longitude: data.longitude };
}

function parseOrder(value: unknown): KitchenOrder {
  const data = record(value, "kitchen order");
  const statuses: KitchenOrderStatus[] = [
    "incoming",
    "preparing",
    "ready",
    "picked_up",
    "delivered",
  ];
  if (
    !validString(data.id) ||
    !statuses.includes(data.status as KitchenOrderStatus) ||
    !Array.isArray(data.lines) ||
    !nonNegative(data.totalAmd) ||
    !validString(data.deliveryAddress) ||
    !validDate(data.createdAt) ||
    (data.prepMinutes !== null &&
      (!Number.isInteger(data.prepMinutes) || (data.prepMinutes as number) < 1)) ||
    (data.courierName !== null && typeof data.courierName !== "string") ||
    (data.courierEtaMinutes !== null &&
      (!Number.isFinite(data.courierEtaMinutes) ||
        (data.courierEtaMinutes as number) < 0)) ||
    (data.dispatchScheduledAt !== null && !validDate(data.dispatchScheduledAt)) ||
    typeof data.courierAssigned !== "boolean" ||
    !Number.isInteger(data.courierDispatchCalls) ||
    (data.courierDispatchCalls as number) < 0 ||
    (data.courierDispatchCalls as number) > 2 ||
    typeof data.handoverRequired !== "boolean"
    ||
    (data.pickupVerificationPayload !== undefined &&
      typeof data.pickupVerificationPayload !== "string")
  ) {
    throw new Error("Restaurant service returned an invalid kitchen order.");
  }
  return {
    id: data.id,
    status: data.status as KitchenOrderStatus,
    ...(typeof data.isOnHold === "boolean" ? { isOnHold: data.isOnHold } : {}),
    canEdit: data.canEdit === true,
    canCancel: data.canCancel === true,
    pendingRefundAmd: nonNegative(data.pendingRefundAmd) ? data.pendingRefundAmd : 0,
    receiptLines: Array.isArray(data.receiptLines)
      ? parseReceiptLines(data.receiptLines)
      : [],
    lines: data.lines.map(parseLine),
    totalAmd: data.totalAmd,
    deliveryAddress: data.deliveryAddress,
    ...(typeof data.notes === "string" ? { notes: data.notes } : {}),
    createdAt: data.createdAt,
    prepMinutes: data.prepMinutes as number | null,
    courierName: data.courierName as string | null,
    courierEtaMinutes: data.courierEtaMinutes as number | null,
    courierPosition: parseCourierPosition(data.courierPosition),
    pickupPosition: parsePickupPosition(data.pickupPosition),
    courierAssigned: data.courierAssigned,
    courierDispatchCalls: data.courierDispatchCalls as number,
    dispatchScheduledAt: data.dispatchScheduledAt as string | null,
    handoverRequired: data.handoverRequired,
    ...(typeof data.pickupVerificationPayload === "string"
      ? { pickupVerificationPayload: data.pickupVerificationPayload }
      : {}),
  };
}

async function authenticatedRequest(path: string, init: RequestInit = {}): Promise<unknown> {
  const token = await getPartnerAccessToken();
  if (!token) throw new Error("Sign in as a restaurant partner to continue.");
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const response = await partnerAuthenticatedFetch(`${getApiBaseUrl("Restaurant")}${path}`, {
    ...init,
    headers,
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const error =
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof body.error === "object" &&
      body.error !== null
        ? body.error
        : null;
    const detail =
      error && "message" in error && typeof error.message === "string"
        ? error.message
        : typeof body === "object" &&
            body !== null &&
            "message" in body &&
            typeof body.message === "string"
          ? body.message
          : `Restaurant service returned ${response.status}.`;
    const code =
      error && "code" in error && typeof error.code === "string"
        ? error.code
        : undefined;
    throw new RestaurantServiceError(detail, response.status, code);
  }
  if (response.status === 204) return null;
  return response.json() as Promise<unknown>;
}

function json(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export async function fetchKitchenDashboard(): Promise<KitchenDashboard> {
  const data = record(
    await authenticatedRequest("/v1/merchants/me/dashboard"),
    "kitchen dashboard",
  );
  const verificationBadges = record(data.verificationBadges, "verification badges");
  const verificationStatuses = [
    "UNVERIFIED",
    "PENDING_REVIEW",
    "VERIFIED",
    "REJECTED",
  ] as const;
  const badgeStatuses = ["NOT_SUBMITTED", "PENDING", "APPROVED", "REJECTED"] as const;
  if (
    !validString(data.restaurantName) ||
    typeof data.online !== "boolean" ||
    !nonNegative(data.earningsTodayAmd) ||
    !Number.isInteger(data.ordersToday) ||
    (data.ordersToday as number) < 0 ||
    !Array.isArray(data.orders) ||
    !verificationStatuses.includes(
      data.verificationStatus as (typeof verificationStatuses)[number],
    ) ||
    !badgeStatuses.includes(
      verificationBadges.businessLicense as (typeof badgeStatuses)[number],
    ) ||
    !badgeStatuses.includes(
      verificationBadges.healthPermit as (typeof badgeStatuses)[number],
    )
  ) {
    throw new Error("Restaurant service returned an invalid kitchen dashboard.");
  }
  return {
    restaurantName: data.restaurantName,
    online: data.online,
    verificationStatus:
      data.verificationStatus as KitchenDashboard["verificationStatus"],
    verificationBadges: {
      businessLicense:
        verificationBadges.businessLicense as KitchenDashboard["verificationBadges"]["businessLicense"],
      healthPermit:
        verificationBadges.healthPermit as KitchenDashboard["verificationBadges"]["healthPermit"],
    },
    earningsTodayAmd: data.earningsTodayAmd,
    ...(nonNegative(data.earningsWeekAmd)
      ? { earningsWeekAmd: data.earningsWeekAmd }
      : {}),
    ...(nonNegative(data.earningsAllTimeAmd)
      ? { earningsAllTimeAmd: data.earningsAllTimeAmd }
      : {}),
    ordersToday: data.ordersToday as number,
    orders: data.orders.map(parseOrder),
  };
}

export async function fetchRestaurantMenu(): Promise<MenuSection[]> {
  const data = record(await authenticatedRequest("/v1/merchants/me/catalog"), "menu");
  if (!Array.isArray(data.sections)) {
    throw new Error("Restaurant service returned an invalid menu.");
  }
  return data.sections.map(parseSection);
}

export async function fetchMerchantCatalogCategory(): Promise<
  "FOOD" | "GROCERY" | "SHOP" | "PHARMACY" | "BEAUTY"
> {
  const response = record(
    await authenticatedRequest("/v1/merchants/me"),
    "merchant profile",
  );
  const merchant = record(response.merchant, "merchant profile");
  if (
    merchant.category !== "FOOD" &&
    merchant.category !== "GROCERY" &&
    merchant.category !== "SHOP" &&
    merchant.category !== "PHARMACY" &&
    merchant.category !== "BEAUTY"
  ) {
    throw new Error("Merchant service returned an unsupported catalog category.");
  }
  return merchant.category;
}

export async function submitRestaurantRegistration(
  input: RestaurantRegistration,
): Promise<{ accountId: string; status: "pending" | "approved" }> {
  if (
    input.legalName.trim().length < 2 ||
    !/^\d{8,12}$/.test(input.taxId.trim()) ||
    !/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/i.test(input.bankIban.replace(/\s/g, "")) ||
    input.address.trim().length < 2 ||
    !Number.isFinite(input.latitude) ||
    !Number.isFinite(input.longitude) ||
    Math.abs(input.latitude) > 90 ||
    Math.abs(input.longitude) > 180 ||
    !input.foodSafetyCertificateUri ||
    !input.businessRegistrationUri ||
    !input.taxRegistrationUri ||
    !input.ownerIdUri
  ) {
    throw new Error("Enter valid business details and capture all four required verification documents.");
  }
  const token = await getPartnerAccessToken();
  if (!token) throw new Error("Sign in as a restaurant partner to continue.");
  const form = new FormData();
  form.append("legalName", input.legalName.trim());
  form.append("taxId", input.taxId.trim());
  form.append("bankIban", input.bankIban.replace(/\s/g, "").toUpperCase());
  form.append("address", input.address.trim());
  form.append("latitude", String(input.latitude));
  form.append("longitude", String(input.longitude));
  form.append("healthPermit", new File(input.foodSafetyCertificateUri));
  form.append("businessLicense", new File(input.businessRegistrationUri));
  form.append("taxRegistration", new File(input.taxRegistrationUri));
  form.append("ownerId", new File(input.ownerIdUri));
  const response = await partnerAuthenticatedFetch(
    `${getApiBaseUrl("Restaurant")}/v1/merchants/verification/submit`,
    { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form },
  );
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message =
      typeof body === "object" &&
      body !== null &&
      "message" in body &&
      typeof body.message === "string"
        ? body.message
        : `Restaurant onboarding returned ${response.status}.`;
    throw new Error(message);
  }
  const data = record(await response.json(), "verification result");
  if (
    !validString(data.accountId) ||
    data.verificationStatus !== "PENDING_REVIEW"
  ) {
    throw new Error("Merchant verification service returned an invalid submission result.");
  }
  return { accountId: data.accountId, status: "pending" };
}

export async function getRestaurantBusinessStatus(): Promise<RestaurantBusinessVerification> {
  const merchant = record(
    await authenticatedRequest("/v1/merchants/verification/status"),
    "merchant verification status",
  );
  if (
    typeof merchant.accountId !== "string" ||
    !/^VNX-(?:BIZ-)?[A-Z0-9]{5}$/.test(merchant.accountId)
  ) {
    throw new Error("Merchant profile returned an invalid Account ID.");
  }
  const status =
    merchant.verificationStatus === "VERIFIED"
      ? "approved"
      : merchant.verificationStatus === "REJECTED"
        ? "rejected"
        : merchant.verificationStatus === "PENDING_REVIEW"
          ? "pending"
          : merchant.verificationStatus === "UNVERIFIED"
            ? "not_started"
            : null;
  if (!status) {
    throw new Error("Restaurant service returned an invalid business review status.");
  }
  return {
    accountId: merchant.accountId,
    status,
    organization: parseMerchantOrganization(merchant.organization),
    ...(typeof merchant.verificationReason === "string"
      ? { reason: merchant.verificationReason }
      : {}),
  };
}

function parseMerchantOrganization(value: unknown): MerchantOrganization | null {
  if (value === null || value === undefined) return null;
  const data = record(value, "merchant organization");
  if (
    !validString(data.id) ||
    !validString(data.businessName) ||
    !validString(data.address) ||
    typeof data.latitude !== "number" ||
    !Number.isFinite(data.latitude) ||
    typeof data.longitude !== "number" ||
    !Number.isFinite(data.longitude) ||
    !["FOOD", "GROCERY", "PHARMACY", "SHOP", "BEAUTY"].includes(
      String(data.category),
    )
  ) {
    throw new Error("Merchant service returned an invalid organization profile.");
  }
  const settings = record(data.storeSettings ?? {}, "merchant organization settings");
  return {
    id: data.id,
    businessName: data.businessName,
    category: data.category as MerchantOrganizationCategory,
    address: data.address,
    latitude: data.latitude,
    longitude: data.longitude,
    shopActivity: validString(settings.shopActivity) ? settings.shopActivity : null,
  };
}

export async function saveMerchantOrganization(
  input: MerchantOrganizationInput,
  existingProfile = false,
): Promise<MerchantOrganization> {
  if (
    input.businessName.trim().length < 2 ||
    input.address.trim().length < 2 ||
    !Number.isFinite(input.latitude) ||
    !Number.isFinite(input.longitude) ||
    Math.abs(input.latitude) > 90 ||
    Math.abs(input.longitude) > 180 ||
    (input.category === "SHOP" && !input.shopActivity?.trim())
  ) {
    throw new Error("Enter an organization name, category, geocoded address, and shop activity when required.");
  }
  const data = record(
    await authenticatedRequest(
      existingProfile ? "/v1/merchants/me/organization" : "/v1/merchants/profile",
      {
        ...json({
          businessName: input.businessName.trim(),
          category: input.category,
          address: input.address.trim(),
          latitude: input.latitude,
          longitude: input.longitude,
          ...(existingProfile
            ? {
                shopActivity:
                  input.category === "SHOP" ? input.shopActivity?.trim() ?? null : null,
              }
            : input.category === "SHOP"
              ? { shopActivity: input.shopActivity?.trim() }
              : {}),
        }),
        method: existingProfile ? "PATCH" : "POST",
      },
    ),
    "merchant organization save",
  );
  const saved = parseMerchantOrganization(data.merchant);
  if (!saved) throw new Error("Merchant service did not return the saved organization.");
  return saved;
}

export type CatalogTemplateSection = {
  key: string;
  name: string;
  iconKey: string;
  iconUrl: string;
  i18n?: {
    name?: Partial<Record<"en" | "hy" | "ru" | "fr", string>>;
  };
};

export type CatalogTemplateCategory =
  | "FOOD"
  | "GROCERY"
  | "SHOP"
  | "PHARMACY"
  | "BEAUTY";

export async function fetchCatalogTemplates(
  category: CatalogTemplateCategory,
): Promise<CatalogTemplateSection[]> {
  const response = await fetch(
    `${getApiBaseUrl("Restaurant")}/v1/catalog/templates?category=${category}`,
  );
  if (!response.ok) {
    throw new Error(`Catalog templates returned ${response.status}.`);
  }
  const data: unknown = await response.json();
  const record =
    typeof data === "object" && data !== null
      ? (data as Record<string, unknown>)
      : null;
  if (!record || !Array.isArray(record.sections)) {
    throw new Error("Catalog templates returned an invalid response.");
  }
  return record.sections.flatMap((value) => {
    if (typeof value !== "object" || value === null) return [];
    const entry = value as Record<string, unknown>;
    if (
      !validString(entry.key) ||
      !validString(entry.name) ||
      !validString(entry.iconKey) ||
      !validString(entry.iconUrl)
    ) {
      return [];
    }
    const i18n =
      typeof entry.i18n === "object" && entry.i18n !== null
        ? (entry.i18n as CatalogTemplateSection["i18n"])
        : undefined;
    return [{
      key: entry.key,
      name: entry.name,
      iconKey: entry.iconKey,
      iconUrl: entry.iconUrl,
      ...(i18n ? { i18n } : {}),
    }];
  });
}

export async function createMenuSection(
  name: string,
  meta?: { iconUrl?: string; i18n?: CatalogTemplateSection["i18n"] },
): Promise<MenuSection> {
  if (name.trim().length < 2 || name.trim().length > 48) {
    throw new Error("Section names must contain between 2 and 48 characters.");
  }
  const data = await authenticatedRequest(
    "/v1/merchants/me/categories",
    json({
      name: name.trim(),
      ...(meta?.iconUrl ? { iconUrl: meta.iconUrl } : {}),
      ...(meta?.i18n ? { i18n: meta.i18n } : {}),
    }),
  );
  return parseSection(data);
}

export async function updateMenuSection(
  sectionId: string,
  patch: { name?: string; sortOrder?: number },
): Promise<MenuSection> {
  if (
    (patch.name !== undefined &&
      (patch.name.trim().length < 2 || patch.name.trim().length > 48)) ||
    (patch.sortOrder !== undefined &&
      (!Number.isInteger(patch.sortOrder) || patch.sortOrder < 0))
  ) {
    throw new Error("Enter a valid category name and order.");
  }
  return parseSection(
    await authenticatedRequest(
      `/v1/merchants/me/categories/${encodeURIComponent(sectionId)}`,
      { ...json(patch), method: "PATCH" },
    ),
  );
}

export async function deleteMenuSection(sectionId: string): Promise<void> {
  await authenticatedRequest(
    `/v1/merchants/me/categories/${encodeURIComponent(sectionId)}`,
    { method: "DELETE" },
  );
}

function parseMerchantBranch(value: unknown): MerchantBranch {
  const data = record(value, "merchant branch");
  if (
    !validString(data.id) ||
    !validString(data.name) ||
    !validString(data.address) ||
    typeof data.latitude !== "number" ||
    !Number.isFinite(data.latitude) ||
    data.latitude < -90 ||
    data.latitude > 90 ||
    typeof data.longitude !== "number" ||
    !Number.isFinite(data.longitude) ||
    data.longitude < -180 ||
    data.longitude > 180 ||
    typeof data.isActive !== "boolean"
  ) {
    throw new Error("Restaurant service returned an invalid merchant branch.");
  }
  return {
    id: data.id,
    name: data.name,
    address: data.address,
    latitude: data.latitude,
    longitude: data.longitude,
    isActive: data.isActive,
    ...(typeof data.district === "string" || data.district === null
      ? { district: data.district as string | null }
      : {}),
    ...(typeof data.resolvedAddress === "string" ||
    data.resolvedAddress === null
      ? { resolvedAddress: data.resolvedAddress as string | null }
      : {}),
    ...(data.operatingHours && typeof data.operatingHours === "object"
      ? {
          operatingHours:
            data.operatingHours as MerchantBranch["operatingHours"],
        }
      : {}),
    ...(typeof data.openStatus === "string"
      ? { openStatus: data.openStatus }
      : {}),
    ...(typeof data.openNow === "boolean" ? { openNow: data.openNow } : {}),
    ...(data.itemAvailability && typeof data.itemAvailability === "object"
      ? {
          itemAvailability:
            data.itemAvailability as MerchantBranch["itemAvailability"],
        }
      : {}),
  };
}

export async function fetchMerchantBranches(): Promise<MerchantBranch[]> {
  const result = record(
    await authenticatedRequest("/v1/merchants/me/branches"),
    "merchant branches",
  );
  if (!Array.isArray(result.branches)) {
    throw new Error("Restaurant service returned an invalid branch list.");
  }
  return result.branches.map(parseMerchantBranch);
}

export async function createMerchantBranch(input: {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}): Promise<MerchantBranch> {
  return parseMerchantBranch(
    await authenticatedRequest(
      "/v1/merchants/me/branches",
      json(input),
    ),
  );
}

export async function updateMerchantBranch(
  branchId: string,
  patch: {
    name?: string;
    address?: string;
    latitude?: number;
    longitude?: number;
    isActive?: boolean;
    openStatus?: "open" | "busy" | "paused" | "closed";
    operatingHours?: Record<string, { open: string; close: string }> | null;
    itemAvailability?: Record<
      string,
      { available?: boolean; stock?: number | null }
    > | null;
  },
): Promise<MerchantBranch> {
  return parseMerchantBranch(
    await authenticatedRequest(
      `/v1/merchants/me/branches/${encodeURIComponent(branchId)}`,
      { ...json(patch), method: "PATCH" },
    ),
  );
}

export async function deleteMerchantBranch(branchId: string): Promise<void> {
  await authenticatedRequest(
    `/v1/merchants/me/branches/${encodeURIComponent(branchId)}`,
    { method: "DELETE" },
  );
}

export async function setMerchantBranchActive(
  branchId: string,
  isActive: boolean,
): Promise<MerchantBranch> {
  return parseMerchantBranch(
    await authenticatedRequest(
      `/v1/merchants/me/branches/${encodeURIComponent(branchId)}`,
      { ...json({ isActive }), method: "PATCH" },
    ),
  );
}

export async function saveMenuItem(
  input: MenuItemInput,
  itemId?: string,
): Promise<MenuItem> {
  if (
    !input.sectionId ||
    input.name.trim().length < 2 ||
    !nonNegative(input.priceAmd) ||
    !Number.isInteger(input.spiceLevel) ||
    input.spiceLevel < 0 ||
    input.spiceLevel > 3
  ) {
    throw new Error("Enter a valid dish name, category, price, and spice level.");
  }
  return parseMenuItem(
    await authenticatedRequest(
      itemId
        ? `/v1/merchants/me/products/${encodeURIComponent(itemId)}`
        : "/v1/merchants/me/products",
      {
        ...json({
          sectionId: input.sectionId,
          name: input.name,
          description: input.description,
          category: input.catalogCategory ?? "FOOD",
          priceAmd: input.priceAmd,
          requiresPrescription: input.requiresPrescription ?? false,
          ...(input.sku ? { sku: input.sku } : {}),
          ...(input.barcode ? { barcode: input.barcode } : {}),
          ...(input.weightGrams ? { weightGrams: input.weightGrams } : {}),
          ...(input.isInStock === undefined ? {} : { isInStock: input.isInStock }),
          ...(input.photoUrl ? { imageUrl: input.photoUrl } : {}),
          optionGroups: input.optionGroups.map(({ label, required, minSelections, maxSelections, options }) => ({
            label,
            required,
            minSelections,
            maxSelections,
            options: options.map(({ label: optionLabel, priceAmd }) => ({
              label: optionLabel,
              priceAmd,
            })),
          })),
        }),
        method: itemId ? "PATCH" : "POST",
      },
    ),
  );
}

export async function deleteMenuItem(itemId: string): Promise<void> {
  await authenticatedRequest(
    `/v1/merchants/me/products/${encodeURIComponent(itemId)}`,
    { method: "DELETE" },
  );
}

export async function setMenuItemAvailability(
  itemId: string,
  available: boolean,
): Promise<MenuItem> {
  return parseMenuItem(
    await authenticatedRequest(
      `/v1/merchants/me/products/${encodeURIComponent(itemId)}/availability`,
      { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ available }) },
    ),
  );
}

export async function setMenuItemPrescriptionRequirement(
  itemId: string,
  requiresPrescription: boolean,
): Promise<MenuItem> {
  return parseMenuItem(
    await authenticatedRequest(
      `/v1/merchants/me/products/${encodeURIComponent(itemId)}`,
      {
        ...json({ requiresPrescription }),
        method: "PATCH",
      },
    ),
  );
}

export async function updateRestaurantOrder(
  orderId: string,
  action: "accept" | "preparing" | "ready" | "dispatch",
  prepMinutes?: number,
): Promise<KitchenOrder> {
  if (action === "accept" && (!Number.isInteger(prepMinutes) || (prepMinutes ?? 0) < 5 || (prepMinutes ?? 0) > 120)) {
    throw new Error("Select a preparation time between 5 and 120 minutes.");
  }
  return parseOrder(
    await authenticatedRequest(
      `/v1/merchants/me/orders/${encodeURIComponent(orderId)}/${action}`,
      json(
        action === "accept"
          ? { prepMinutes, courierDispatchAtFraction: 0.5 }
          : {},
      ),
    ),
  );
}

export async function controlRestaurantOrder(
  orderId: string,
  action: "hold" | "resume",
): Promise<KitchenOrder> {
  const result = record(
    await authenticatedRequest(
      `/v1/merchants/me/orders/${encodeURIComponent(orderId)}/control`,
      json({ action }),
    ),
    "order control",
  );
  if (typeof result.isOnHold !== "boolean") {
    throw new Error("Restaurant service returned an invalid order control state.");
  }
  const dashboard = await fetchKitchenDashboard();
  const order = dashboard.orders.find((item) => item.id === orderId);
  if (!order || order.isOnHold !== result.isOnHold) {
    throw new Error("Restaurant service did not return the updated order.");
  }
  return order;
}

export async function editRestaurantOrder(
  orderId: string,
  input: {
    items: { itemId: string; quantity: number }[];
    additions?: { catalogItemId: string; quantity: number }[];
    notes: string;
  },
): Promise<KitchenOrder> {
  return parseOrder(
    await authenticatedRequest(
      `/v1/merchants/me/orders/${encodeURIComponent(orderId)}/edit`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
    ),
  );
}

export async function markRestaurantItemOutOfStock(
  orderId: string,
  itemId: string,
): Promise<{ refundAmd: number; refundStatus: string }> {
  const result = record(
    await authenticatedRequest(
      `/v1/merchants/me/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/out-of-stock`,
      json({}),
    ),
    "out-of-stock adjustment",
  );
  if (
    !nonNegative(result.refundAmd) ||
    typeof result.refundStatus !== "string"
  ) {
    throw new Error("Restaurant service returned an invalid item adjustment.");
  }
  return {
    refundAmd: result.refundAmd,
    refundStatus: result.refundStatus,
  };
}

export async function cancelRestaurantOrder(orderId: string): Promise<void> {
  const result = record(
    await authenticatedRequest(
      `/v1/merchants/me/orders/${encodeURIComponent(orderId)}/cancel`,
      json({}),
    ),
    "order cancellation",
  );
  if (result.status !== "CANCELLED") {
    throw new Error("Restaurant service did not confirm the order cancellation.");
  }
}

export async function verifyCourierHandover(
  orderId: string,
  code: string,
): Promise<KitchenOrder> {
  if (!/^\d{4}$/.test(code)) throw new Error("Enter the four-digit handover code.");
  return parseOrder(
    await authenticatedRequest(
      `/v1/merchants/me/orders/${encodeURIComponent(orderId)}/handover`,
      json({ code }),
    ),
  );
}

export async function setRestaurantOnline(online: boolean): Promise<boolean> {
  const data = record(
    await authenticatedRequest(
      "/v1/merchants/me/availability",
      { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acceptsOrders: online }) },
    ),
    "availability",
  );
  if (typeof data.acceptsOrders !== "boolean") {
    throw new Error("Restaurant service returned an invalid availability status.");
  }
  return data.acceptsOrders;
}
