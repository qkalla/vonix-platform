import {
  CatalogCategory,
  DeliveryVertical,
  OrderStatus,
  OrderType,
  Prisma,
  Role,
  StoreOrderStatus,
} from "@prisma/client";
import type { FastifyPluginAsync } from "fastify";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getMerchantCatalog } from "../catalogCache.js";
import { prisma } from "../db.js";
import {
  merchantIdSchema,
  orderIdSchema,
  publicOrderNumber,
  sectorSequenceForOrder,
} from "../entityIds.js";
import { ApiError } from "../errors.js";
import {
  dispatchCapacityForOrder,
  getRoadEtaSeconds,
  getRoadRouteMetrics,
  orderCapacityMetrics,
  serviceTierForOrder,
} from "../dispatchService.js";
import { redis } from "../redis.js";
import { requireIdempotencyKey } from "../idempotency.js";
import {
  applyWelcomeDiscount,
  applyVonixCoinRedemption,
  calculateFoodOrderTotals,
  calculatePricingReceipt,
  cleanAmd,
  DEFAULT_PLATFORM_COMMISSION_RATE,
  MERCHANT_COMMISSION_RATE,
  publicReceiptLines,
  RIDE_PLATFORM_COMMISSION_RATE,
} from "../pricing.js";
import {
  availableVonixCoinRedemptionAmd,
  maxVonixCoinRedemption,
  redeemVonixCoins,
} from "../vonixCoins.js";
import {
  branchItemAvailable,
  selectFulfillmentBranch,
} from "../branchOperations.js";
import { calculateMerchantDeliveryPrice } from "../merchantDeliveryPricing.js";
import {
  branchDeliversToPoint,
  formatOpensAtLocal,
} from "../merchantDeliveryPricing.js";
import { assertPointsInActiveServiceRegions } from "../geo/serviceAreas.js";
import { calculateSurgePricing } from "../surgePricingService.js";
import {
  foodStoreCategory,
  foodTrackingStage,
  orderStatusForClient,
} from "../foodOrderTracking.js";
import type { PricingReceipt } from "../pricing.js";
import {
  getOrderDeliveryEstimate,
  publishOrderStatus,
} from "../websocket/tracking.js";
import { wakeOrderRequestScans } from "../scanFlags.js";
import {
  claimWelcomePromotionIdentity,
  welcomeDiscountForCustomer,
} from "../welcomePromotion.js";
import { getInstallIdFromRequest } from "../installIdentity.js";
import { redeemPromoForOrder, resolvePromoDiscount } from "../promoPricing.js";
import {
  formatYerevanTime,
  parseOperatingHours,
  resolveScheduledSlot,
  storeAvailability,
} from "../storeHours.js";
import { merchantAcceptanceDeadline } from "../merchantAcceptance.js";

const coordinateSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
}).strict();
const cartLineSchema = z.object({
  menuItemId: z.string().cuid(),
  quantity: z.number().int().min(1).max(99),
  selectedAddons: z.array(z.object({
    groupId: z.string().cuid(),
    optionIds: z.array(z.string().cuid()).max(20),
  }).strict()).max(20),
}).strict();
const quoteSchema = z.object({
  restaurantId: merchantIdSchema,
  deliveryLocation: coordinateSchema.optional(),
  deliveryAddress: z.string().trim().max(200).optional(),
  languageCode: z.enum(["en", "hy", "ru", "fr"]),
  vonixCoinsToRedeem: z.number().int().min(0).max(10_000_000).default(0),
  promoCode: z.string().trim().min(2).max(64).optional(),
  fulfillmentMode: z.enum(["delivery", "pickup"]).optional(),
  includeCutlery: z.boolean().optional(),
  preferredBranchId: z.string().cuid().optional(),
  items: z.array(cartLineSchema).min(1).max(50),
}).strict();
const placeSchema = quoteSchema.extend({
  quoteId: z.uuid(),
  specialInstructions: z.string().trim().max(500).optional(),
  scheduledFor: z.iso.datetime().optional(),
  paymentMethod: z.enum(["CASH", "CARD", "WALLET"]).optional(),
}).strict();
const orderIdParams = z.object({ orderId: orderIdSchema }).strict();

const quoteTtlSeconds = 5 * 60;
const serviceFeeRate = 0.05;

const DELIVERY_VERTICAL_FOR_CATEGORY: Record<CatalogCategory, DeliveryVertical> = {
  FOOD: DeliveryVertical.RESTAURANT,
  GROCERY: DeliveryVertical.MARKET,
  PHARMACY: DeliveryVertical.PHARMACY,
  SHOP: DeliveryVertical.SHOP,
  BEAUTY: DeliveryVertical.BEAUTY,
};

type QuoteInput = z.infer<typeof quoteSchema>;
type PricedLine = {
  menuItemId: string;
  itemName: string;
  quantity: number;
  unitPriceAmd: number;
  weightGrams: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  requiresPrescription: boolean;
  selectedOptions: {
    groupId: string;
    groupLabel: string;
    options: { id: string; label: string; priceAmd: number }[];
  }[];
};
type StoredFoodQuote = {
  quoteId: string;
  customerId: string;
  merchantId: string;
  merchantBranchId: string | null;
  type: OrderType;
  pickupLabel: string;
  pickupLatitude: number;
  pickupLongitude: number;
  deliveryLocation: { lat: number; lng: number };
  deliveryAddress: string;
  deliveryDistanceMeters: number;
  deliveryDistanceKm: number;
  deliveryZoneName: string;
  deliveryEtaMinutes: number;
  minimumOrderAmd: number;
  currency: "AMD";
  deliveryLocationSource: "provided" | "saved_address" | "merchant_fallback";
  requiresAddressSelection: boolean;
  resolvedDeliveryAddress: string;
  dispatchCapacity: "moped" | "car" | "cargo";
  capacityMetrics: {
    weightKg: number;
    volumeLiters: number;
    largestDimensionCm: number;
  };
  inputFingerprint: string;
  items: PricedLine[];
  itemSubtotalAmd: number;
  deliveryFeeAmd: number;
  baseDeliveryFeeAmd: number;
  surgeZone: string;
  weatherCondition: string;
  weatherSurchargeAmd: number;
  demandMultiplier: number;
  totalMultiplier: number;
  serviceFeeAmd: number;
  totalAmd: number;
  promoDiscountAmd: number;
  promoCodeId: string | null;
  promoCode: string | null;
  coinRedemptionAmd: number;
  welcomeDiscountAmd: number;
  maxCoinRedemptionAmd: number;
  availability: {
    openNow: boolean;
    opensAt: string | null;
    opensAtLabel: string | null;
    reason: string;
  };
  fulfillingBranch: {
    id: string | null;
    name: string | null;
    district: string | null;
    openNow: boolean;
    opensAt: string | null;
    isFallback: boolean;
  };
  pricingReceipt: PricingReceipt;
  expiresAt: string;
};

/**
 * Deterministic cart fingerprint: item/addon ordering is canonicalized so a
 * re-ordered (but identical) cart never produces a false QUOTE_MISMATCH.
 * Non-pricing metadata (special instructions, notes) is intentionally
 * excluded — it cannot change the quoted price.
 */
function canonicalQuoteItems(items: QuoteInput["items"]) {
  return items
    .map((line) => ({
      menuItemId: line.menuItemId,
      quantity: line.quantity,
      selectedAddons: line.selectedAddons
        .map((selection) => ({
          groupId: selection.groupId,
          optionIds: [...selection.optionIds].sort(),
        }))
        .sort((a, b) => a.groupId.localeCompare(b.groupId)),
    }))
    .sort(
      (a, b) =>
        a.menuItemId.localeCompare(b.menuItemId) ||
        JSON.stringify(a.selectedAddons).localeCompare(
          JSON.stringify(b.selectedAddons),
        ),
    );
}

function fingerprint(input: QuoteInput): string {
  return JSON.stringify({
    restaurantId: input.restaurantId,
    deliveryLocation: input.deliveryLocation,
    deliveryAddress: input.deliveryAddress,
    fulfillmentMode: input.fulfillmentMode ?? "delivery",
    includeCutlery: input.includeCutlery ?? false,
    vonixCoinsToRedeem: input.vonixCoinsToRedeem,
    promoCode: input.promoCode?.trim().toUpperCase() ?? null,
    preferredBranchId: input.preferredBranchId ?? null,
    items: canonicalQuoteItems(input.items),
  });
}

async function buildQuote(
  input: QuoteInput,
  customerId: string,
  installId: string | null,
): Promise<Omit<StoredFoodQuote, "quoteId" | "expiresAt">> {
  const [catalog, merchant] = await Promise.all([
    getMerchantCatalog(input.restaurantId),
    prisma.merchantProfile.findUnique({
      where: { id: input.restaurantId },
      select: {
        id: true,
        category: true,
        address: true,
        latitude: true,
        longitude: true,
        isVerified: true,
        acceptsOrders: true,
        storeSettings: true,
        deliveryFeeOverrideAmd: true,
        deliveryFreeThresholdAmd: true,
        deliveryPromoFeeAmd: true,
        branches: {
          where: { isActive: true },
          select: {
            id: true,
            name: true,
            address: true,
            latitude: true,
            longitude: true,
            district: true,
            operatingHours: true,
            openStatus: true,
            itemAvailability: true,
            deliveryRadiusKm: true,
            deliveryZonePolygon: true,
          },
        },
      },
    }),
  ]);
  if (!catalog || !merchant || !merchant.isVerified || !merchant.acceptsOrders) {
    throw new ApiError(409, "STORE_UNAVAILABLE", "This store is not accepting orders.");
  }
  const savedAddress = input.deliveryLocation
    ? null
    : await prisma.savedAddress.findFirst({
        where: {
          clientProfile: { userId: customerId },
          ...(input.deliveryAddress
            ? {
                OR: [
                  { description: { equals: input.deliveryAddress, mode: "insensitive" as const } },
                  { label: { equals: input.deliveryAddress, mode: "insensitive" as const } },
                ],
              }
            : {}),
        },
        orderBy: { updatedAt: "desc" },
        select: {
          latitude: true,
          longitude: true,
          description: true,
        },
      });
  const deliveryLocationSource = input.deliveryLocation
    ? "provided"
    : savedAddress
      ? "saved_address"
      : "merchant_fallback";
  const deliveryLocation =
    input.deliveryLocation ??
    (savedAddress
      ? {
          lat: Number(savedAddress.latitude),
          lng: Number(savedAddress.longitude),
        }
      : { lat: Number(merchant.latitude), lng: Number(merchant.longitude) });
  // Smart routing: pick the nearest branch that is OPEN right now
  // (branch hours/status aware), falling back to the nearest branch with
  // its next opening time when every branch is closed.
  const fulfillmentBranches = [
    {
      id: null,
      name: null,
      address: merchant.address,
      latitude: merchant.latitude,
      longitude: merchant.longitude,
      district: null,
      operatingHours: null,
      openStatus: "open",
      itemAvailability: null,
    },
    ...merchant.branches,
  ];
  const fulfillment = selectFulfillmentBranch(
    deliveryLocation,
    fulfillmentBranches,
    merchant,
    input.preferredBranchId ?? null,
  );
  const nearestBranch = fulfillment.branch;
  // Delivery-zone parity with the storefront: the SAME polygon/radius gate runs
  // here (against the RESOLVED delivery location, which may come from a saved
  // address) so a store that lists as deliverable can never fail at checkout.
  if (
    input.fulfillmentMode !== "pickup" &&
    !branchDeliversToPoint(
      {
        latitude: nearestBranch.latitude as number | string | { toNumber(): number },
        longitude: nearestBranch.longitude as number | string | { toNumber(): number },
        deliveryRadiusKm: (nearestBranch as { deliveryRadiusKm?: unknown }).deliveryRadiusKm as
          | number
          | string
          | { toNumber(): number }
          | null
          | undefined,
        deliveryZonePolygon: (nearestBranch as { deliveryZonePolygon?: unknown })
          .deliveryZonePolygon,
      },
      deliveryLocation,
    )
  ) {
    throw new ApiError(
      422,
      "OUT_OF_DELIVERY_ZONE",
      "This store doesn't deliver to the new address",
      { deliveryBlockedReason: "OUT_OF_DELIVERY_ZONE" },
    );
  }
  const resolvedDeliveryAddress =
    input.deliveryAddress?.trim() ||
    savedAddress?.description ||
    nearestBranch.address;
  const availableItems = new Map(
    catalog.menuSections.flatMap((section) => section.items.map((item) => [item.id, item] as const)),
  );
  const lines = input.items.map((line): PricedLine => {
    const item = availableItems.get(line.menuItemId);
    if (
      !item ||
      !branchItemAvailable(nearestBranch, item.id, item.isInStock)
    ) {
      throw new ApiError(409, "ITEM_UNAVAILABLE", "One or more selected items are not available at the selected branch.");
    }
    const selectedGroups = new Map(
      line.selectedAddons.map((selection) => [selection.groupId, selection.optionIds]),
    );
    if (selectedGroups.size !== line.selectedAddons.length) {
      throw new ApiError(400, "INVALID_ITEM_OPTIONS", "An item option group was selected more than once.");
    }
    const knownGroups = new Set(item.optionGroups.map((group) => group.id));
    if ([...selectedGroups.keys()].some((groupId) => !knownGroups.has(groupId))) {
      throw new ApiError(400, "INVALID_ITEM_OPTIONS", "An item option group does not belong to this product.");
    }
    let optionTotal = 0;
    const selectedOptions = item.optionGroups.map((group) => {
      const optionIds = selectedGroups.get(group.id) ?? [];
      if (new Set(optionIds).size !== optionIds.length) {
        throw new ApiError(400, "INVALID_ITEM_OPTIONS", "An item option was selected more than once.");
      }
      if (
        optionIds.length < group.minSelections ||
        optionIds.length > group.maxSelections
      ) {
        throw new ApiError(400, "INVALID_ITEM_OPTIONS", `Choose a valid number of options for ${group.label}.`);
      }
      const optionsById = new Map(group.options.map((option) => [option.id, option]));
      const options = optionIds.map((optionId) => {
        const option = optionsById.get(optionId);
        if (!option) {
          throw new ApiError(409, "ITEM_OPTION_UNAVAILABLE", "A selected item option is no longer available.");
        }
        optionTotal += option.priceDeltaAmd;
        return {
          id: option.id,
          label: option.label,
          priceAmd: option.priceDeltaAmd,
        };
      });
      return {
        groupId: group.id,
        groupLabel: group.label,
        options,
      };
    }).filter((group) => group.options.length > 0);
    const unitPriceAmd = item.priceAmd + optionTotal;
    return {
      menuItemId: item.id,
      itemName: item.name,
      quantity: line.quantity,
      unitPriceAmd,
      weightGrams: item.weightGrams,
      lengthCm: item.lengthCm,
      widthCm: item.widthCm,
      heightCm: item.heightCm,
      requiresPrescription: item.requiresPrescription,
      selectedOptions,
    };
  });

  const itemSubtotalAmd = lines.reduce(
    (sum, item) => sum + item.unitPriceAmd * item.quantity,
    0,
  );
  if (!Number.isSafeInteger(itemSubtotalAmd) || itemSubtotalAmd > 10_000_000) {
    throw new ApiError(400, "CART_TOTAL_INVALID", "The selected cart total is too large.");
  }
  if (merchant.category === "PHARMACY" && lines.some((line) => line.requiresPrescription)) {
    throw new ApiError(
      409,
      "PRESCRIPTION_CHECKOUT_REQUIRED",
      "A prescription is required for one or more items in this cart.",
    );
  }
  const pickup = {
    lat: Number(nearestBranch.latitude),
    lng: Number(nearestBranch.longitude),
  };
  assertPointsInActiveServiceRegions([pickup, deliveryLocation]);
  const routeMetrics = await getRoadRouteMetrics(pickup, deliveryLocation);
  const deliveryDistanceMeters = routeMetrics.distanceMeters;
  const dispatchOrder = {
    type:
      merchant.category === "FOOD"
        ? OrderType.FOOD_DELIVERY
        : OrderType.GROCERY_PICKUP,
    items: lines.map((line) => ({
      quantity: line.quantity,
      catalogItem: {
        weightGrams: line.weightGrams,
        lengthCm: line.lengthCm,
        widthCm: line.widthCm,
        heightCm: line.heightCm,
      },
    })),
  };
  const dispatchCapacity = dispatchCapacityForOrder(dispatchOrder);
  if (dispatchCapacity === "standard") {
    throw new Error("Merchant delivery order must have a supported dispatch capacity.");
  }
  const capacityMetrics = orderCapacityMetrics(dispatchOrder);
  const deliveryPricing = await calculateMerchantDeliveryPrice(prisma, {
    vertical: DELIVERY_VERTICAL_FOR_CATEGORY[merchant.category],
    store: pickup,
    customer: deliveryLocation,
    distanceKm: deliveryDistanceMeters / 1000,
    etaMinutes: routeMetrics.durationSeconds / 60,
    subtotalAmd: itemSubtotalAmd,
    merchant: {
      deliveryFeeOverrideAmd: merchant.deliveryFeeOverrideAmd,
      deliveryFreeThresholdAmd: merchant.deliveryFreeThresholdAmd,
      deliveryPromoFeeAmd: merchant.deliveryPromoFeeAmd,
    },
  });
  const baseDeliveryFeeAmd = deliveryPricing.deliveryFeeAmd;
  const surge = await calculateSurgePricing({
    origin: pickup,
    baseFeeAmd: baseDeliveryFeeAmd,
  });
  const deliveryFeeAmd = deliveryPricing.deliveryFeeAmd;
  const serviceFeeAmd = Math.max(100, Math.round(itemSubtotalAmd * serviceFeeRate));
  const maxCoinRedemptionAmd = await prisma.$transaction((transaction) =>
    availableVonixCoinRedemptionAmd(
      transaction,
      customerId,
      itemSubtotalAmd,
      new Date(),
    ),
  );
  const coinRedemptionAmd = input.vonixCoinsToRedeem;
  if (
    coinRedemptionAmd > maxVonixCoinRedemption(itemSubtotalAmd) ||
    coinRedemptionAmd > maxCoinRedemptionAmd
  ) {
    throw new ApiError(
      409,
      "COIN_REDEMPTION_UNAVAILABLE",
      "Your Vonix Coin balance or the platform reserve changed. Refresh checkout and try again.",
    );
  }
  const preDiscountTotalAmd = cleanAmd(
    itemSubtotalAmd + deliveryFeeAmd + serviceFeeAmd,
  );
  const welcomeDiscountAmd = await prisma.$transaction((transaction) =>
    welcomeDiscountForCustomer(
      transaction,
      customerId,
      preDiscountTotalAmd,
      installId,
    ),
  );
  const promoResolution = input.promoCode
    ? await resolvePromoDiscount(prisma, {
        code: input.promoCode,
        userId: customerId,
        subtotalAmd: itemSubtotalAmd,
        service:
          merchant.category === "FOOD"
            ? "food"
            : merchant.category === "PHARMACY"
              ? "market"
              : "market",
      })
    : null;
  const promoDiscountAmd = Math.min(
    promoResolution?.discountAmd ?? 0,
    Math.max(0, preDiscountTotalAmd - coinRedemptionAmd - welcomeDiscountAmd),
  );
  const totalAmd = calculateFoodOrderTotals({
    itemSubtotalAmd,
    deliveryFeeAmd,
    serviceFeeAmd,
    coinRedemptionAmd,
    welcomeDiscountAmd,
    promoDiscountAmd,
  }).totalAmd;
  const type =
    merchant.category === "FOOD"
      ? OrderType.FOOD_DELIVERY
      : OrderType.GROCERY_PICKUP;
  return {
    customerId,
    merchantId: merchant.id,
    merchantBranchId: nearestBranch.id,
    type,
    pickupLabel: nearestBranch.address,
    pickupLatitude: pickup.lat,
    pickupLongitude: pickup.lng,
    deliveryLocation,
    deliveryAddress: resolvedDeliveryAddress,
    deliveryDistanceMeters,
    deliveryDistanceKm: deliveryPricing.distanceKm,
    deliveryZoneName: deliveryPricing.zoneName,
    deliveryEtaMinutes: deliveryPricing.etaMinutes,
    minimumOrderAmd: deliveryPricing.minOrderAmd,
    currency: deliveryPricing.currency,
    deliveryLocationSource,
    requiresAddressSelection:
      input.fulfillmentMode !== "pickup" &&
      deliveryLocationSource === "merchant_fallback",
    resolvedDeliveryAddress,
    dispatchCapacity,
    capacityMetrics,
    inputFingerprint: fingerprint(input),
    items: lines,
    itemSubtotalAmd,
    deliveryFeeAmd,
    baseDeliveryFeeAmd: surge.baseFeeAmd,
    surgeZone: surge.zone,
    weatherCondition: surge.weatherCondition,
    weatherSurchargeAmd: surge.weatherSurchargeAmd,
    demandMultiplier: surge.demandMultiplier,
    totalMultiplier: surge.totalMultiplier,
    serviceFeeAmd,
    totalAmd,
    promoDiscountAmd,
    promoCodeId: promoResolution?.promo.id ?? null,
    promoCode: promoResolution ? input.promoCode!.trim().toUpperCase() : null,
    coinRedemptionAmd,
    maxCoinRedemptionAmd,
    welcomeDiscountAmd,
    availability: (() => {
      const a = storeAvailability({
        acceptsOrders: merchant.acceptsOrders,
        storeSettings: merchant.storeSettings,
      });
      return {
        openNow: fulfillment.openNow,
        opensAt: fulfillment.opensAt ?? a.opensAt,
        opensAtLabel: formatYerevanTime(fulfillment.opensAt ?? a.opensAt),
        opensAtLocalFormatted: fulfillment.openNow
          ? null
          : formatOpensAtLocal(fulfillment.opensAt ?? a.opensAt),
        reason: a.reason,
      };
    })(),
    fulfillingBranch: {
      id: nearestBranch.id,
      name: nearestBranch.name ?? null,
      district: nearestBranch.district ?? null,
      openNow: fulfillment.openNow,
      opensAt: fulfillment.opensAt,
      isFallback: fulfillment.isFallback,
    },
    pricingReceipt: applyVonixCoinRedemption(
      applyWelcomeDiscount(calculatePricingReceipt({
        service: "food",
        baseFareAmd: preDiscountTotalAmd,
        itemSubtotalAmd,
        deliveryFeeAmd,
        serviceFeeAmd,
        ...(dispatchCapacity === "car"
          ? { driverCommissionRate: RIDE_PLATFORM_COMMISSION_RATE }
          : dispatchCapacity === "cargo"
            ? { driverCommissionRate: DEFAULT_PLATFORM_COMMISSION_RATE }
            : {}),
        merchantCommissionRate: MERCHANT_COMMISSION_RATE,
      }), welcomeDiscountAmd),
      coinRedemptionAmd,
    ),
  };
}

export const foodOrderRoutes: FastifyPluginAsync = async (app) => {
  app.post("/orders/quote", { preHandler: app.authenticate }, async (request) => {
    if (!request.user.roles.includes(Role.CLIENT)) {
      throw new ApiError(403, "CUSTOMER_ACCESS_REQUIRED", "Customer access is required to place an order.");
    }
    const input = quoteSchema.parse(request.body);
    const installId = getInstallIdFromRequest(request);
    const quote = await buildQuote(input, request.user.sub, installId);
    const quoteId = randomUUID();
    const expiresAt = new Date(Date.now() + quoteTtlSeconds * 1_000);
    const stored: StoredFoodQuote = {
      ...quote,
      quoteId,
      expiresAt: expiresAt.toISOString(),
    };
    await redis.set(
      `food:quote:${quoteId}`,
      JSON.stringify(stored),
      "EX",
      quoteTtlSeconds,
    );
    return {
      quoteId,
      itemSubtotalAmd: quote.itemSubtotalAmd,
      subtotalAmd: quote.itemSubtotalAmd,
      deliveryFeeAmd: quote.deliveryFeeAmd,
      deliveryDistanceMeters: quote.deliveryDistanceMeters,
      deliveryDistanceKm: quote.deliveryDistanceKm,
      deliveryZoneName: quote.deliveryZoneName,
      deliveryEtaMinutes: quote.deliveryEtaMinutes,
      distanceKm: quote.deliveryDistanceKm,
      zoneName: quote.deliveryZoneName,
      etaMinutes: quote.deliveryEtaMinutes,
      minimumOrderAmd: quote.minimumOrderAmd,
      currency: quote.currency,
      discountAmd:
        quote.promoDiscountAmd +
        quote.coinRedemptionAmd +
        quote.welcomeDiscountAmd,
      meetsMinimumOrder: quote.itemSubtotalAmd >= quote.minimumOrderAmd,
      requiresAddressSelection: quote.requiresAddressSelection,
      resolvedDeliveryAddress: quote.resolvedDeliveryAddress,
      surge: {
        zone: quote.surgeZone,
        baseFeeAmd: quote.baseDeliveryFeeAmd,
        weatherCondition: quote.weatherCondition,
        weatherSurchargeAmd: quote.weatherSurchargeAmd,
        demandMultiplier: quote.demandMultiplier,
        totalMultiplier: quote.totalMultiplier,
      },
      serviceFeeAmd: quote.serviceFeeAmd,
      totalAmd: quote.totalAmd,
      promoDiscountAmd: quote.promoDiscountAmd,
      ...(quote.promoCode ? { promoCode: quote.promoCode } : {}),
      coinRedemptionAmd: quote.coinRedemptionAmd,
      maxCoinRedemptionAmd: quote.maxCoinRedemptionAmd,
      welcomeDiscountAmd: quote.welcomeDiscountAmd,
      availability: quote.availability,
      fulfillingBranch: quote.fulfillingBranch,
      expiresAt: stored.expiresAt,
      expiresInSeconds: quoteTtlSeconds,
    };
  });

  app.post("/orders", { preHandler: app.authenticate }, async (request, reply) => {
    if (!request.user.roles.includes(Role.CLIENT)) {
      throw new ApiError(403, "CUSTOMER_ACCESS_REQUIRED", "Customer access is required to place an order.");
    }
    if (request.user.isGuest) {
      throw new ApiError(401, "AUTH_REQUIRED", "Create an account or sign in to place orders.");
    }
    const input = placeSchema.parse(request.body);
    await requireIdempotencyKey(request, "food-order-create");
    // Per-user anti-spam: cap concurrent food orders and enforce a short
    // creation cooldown so a single client cannot flood dispatch. Mirrors the
    // ride/moped/cargo booking guard in requests.ts.
    const ACTIVE_ORDER_STATUSES = [
      "REQUESTED",
      "ACCEPTED",
      "DRIVER_EN_ROUTE",
      "ARRIVED_AT_PICKUP",
      "PREPARING",
      "READY_FOR_PICKUP",
      "READY_FOR_DELIVERY",
      "PICKED_UP",
      "IN_TRANSIT",
    ] as const;
    const activeFoodOrderCount = await prisma.order.count({
      where: {
        customerId: request.user.sub,
        type: OrderType.FOOD_DELIVERY,
        status: { in: [...ACTIVE_ORDER_STATUSES] },
      },
    });
    if (activeFoodOrderCount >= 5) {
      throw new ApiError(
        409,
        "ACTIVE_ORDER_LIMIT",
        "You already have 5 active orders. Complete or cancel one before ordering again.",
      );
    }
    const foodCooldownKey = `food:order:cooldown:${request.user.sub}`;
    const cooldownClaim = await redis.set(
      foodCooldownKey,
      "1",
      "EX",
      20,
      "NX",
    );
    if (!cooldownClaim) {
      throw new ApiError(
        429,
        "ORDER_RATE_LIMITED",
        "Please wait a moment before placing another order.",
      );
    }
    const quoteKey = `food:quote:${input.quoteId}`;
    const serializedQuote = await redis.eval(
      'local value = redis.call("GET", KEYS[1]); if value then redis.call("DEL", KEYS[1]); end; return value',
      1,
      quoteKey,
    ) as string | null;
    if (!serializedQuote) {
      // Release the cooldown: nothing was created, so the client must be able
      // to re-quote and retry immediately.
      await redis.del(foodCooldownKey);
      throw new ApiError(409, "QUOTE_EXPIRED", "This checkout quote expired. Recalculate your order.");
    }
    let quote: StoredFoodQuote;
    try {
      quote = JSON.parse(serializedQuote) as StoredFoodQuote;
    } catch {
      await redis.del(quoteKey);
      throw new ApiError(500, "QUOTE_INVALID", "The checkout quote could not be read.");
    }
    const quoteInput: QuoteInput = {
      restaurantId: input.restaurantId,
      deliveryLocation: input.deliveryLocation,
      deliveryAddress: input.deliveryAddress,
      languageCode: input.languageCode,
      vonixCoinsToRedeem: input.vonixCoinsToRedeem,
      promoCode: input.promoCode,
      fulfillmentMode: input.fulfillmentMode,
      includeCutlery: input.includeCutlery,
      preferredBranchId: input.preferredBranchId,
      items: input.items,
    };
    if (
      quote.customerId !== request.user.sub ||
      quote.inputFingerprint !== fingerprint(quoteInput) ||
      Date.parse(quote.expiresAt) <= Date.now()
    ) {
      throw new ApiError(409, "QUOTE_MISMATCH", "The cart no longer matches its checkout quote.");
    }
    const installId = getInstallIdFromRequest(request);
    const freshQuote = await buildQuote(quoteInput, request.user.sub, installId);
    if (freshQuote.requiresAddressSelection) {
      throw new ApiError(
        422,
        "DELIVERY_ADDRESS_REQUIRED",
        "Choose a delivery address before placing this order.",
      );
    }
    if (freshQuote.itemSubtotalAmd < freshQuote.minimumOrderAmd) {
      throw new ApiError(
        409,
        "MINIMUM_ORDER_NOT_MET",
        `This delivery requires a minimum order of ${freshQuote.minimumOrderAmd} AMD.`,
      );
    }
    if (
      freshQuote.itemSubtotalAmd !== quote.itemSubtotalAmd ||
      freshQuote.deliveryFeeAmd !== quote.deliveryFeeAmd ||
      freshQuote.deliveryDistanceMeters !== quote.deliveryDistanceMeters ||
      freshQuote.dispatchCapacity !== quote.dispatchCapacity ||
      freshQuote.weatherCondition !== quote.weatherCondition ||
      freshQuote.demandMultiplier !== quote.demandMultiplier ||
      freshQuote.totalMultiplier !== quote.totalMultiplier ||
      freshQuote.serviceFeeAmd !== quote.serviceFeeAmd ||
      freshQuote.coinRedemptionAmd !== quote.coinRedemptionAmd ||
      freshQuote.welcomeDiscountAmd !== quote.welcomeDiscountAmd ||
      freshQuote.promoDiscountAmd !== quote.promoDiscountAmd ||
      freshQuote.promoCodeId !== quote.promoCodeId ||
      freshQuote.maxCoinRedemptionAmd < quote.coinRedemptionAmd ||
      freshQuote.merchantBranchId !== quote.merchantBranchId
    ) {
      throw new ApiError(409, "QUOTE_CHANGED", "The store or cart changed. Recalculate the checkout quote.");
    }
    const order = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "User" WHERE "id" = ${request.user.sub} FOR UPDATE
      `;
      const currentWelcomeDiscount = await welcomeDiscountForCustomer(
        tx,
        request.user.sub,
        cleanAmd(
          quote.itemSubtotalAmd + quote.deliveryFeeAmd + quote.serviceFeeAmd,
        ),
        installId,
      );
      if (currentWelcomeDiscount !== quote.welcomeDiscountAmd) {
        throw new ApiError(
          409,
          "WELCOME_PROMO_CHANGED",
          "Your welcome offer changed. Refresh checkout and try again.",
        );
      }
      const merchant = await tx.merchantProfile.findUnique({
        where: { id: quote.merchantId },
        select: { isVerified: true, acceptsOrders: true, storeSettings: true },
      });
      if (!merchant?.isVerified || !merchant.acceptsOrders) {
        throw new ApiError(409, "STORE_UNAVAILABLE", "This store is not accepting orders.");
      }

      // Working-hours enforcement: immediate orders require OPEN_NOW;
      // scheduled pre-orders are allowed inside upcoming opening hours and
      // must be card-paid so the merchant never receives unverified cash.
      const availability = storeAvailability({
        acceptsOrders: merchant.acceptsOrders,
        storeSettings: merchant.storeSettings,
      });
      const scheduledForDate = input.scheduledFor
        ? new Date(input.scheduledFor)
        : null;
      const paymentMethod = input.paymentMethod ?? "CASH";
      const operatingHours = parseOperatingHours(
        merchant.storeSettings &&
          typeof merchant.storeSettings === "object" &&
          !Array.isArray(merchant.storeSettings)
          ? (merchant.storeSettings as Record<string, unknown>).operatingHours
          : undefined,
      );
      if (!availability.openNow) {
        if (
          availability.reason === "MANUALLY_CLOSED" ||
          availability.reason === "HOLIDAY_CLOSED" ||
          availability.reason === "NO_HOURS"
        ) {
          throw new ApiError(
            409,
            "MERCHANT_OFFLINE",
            availability.reason === "HOLIDAY_CLOSED"
              ? "This store is closed for a holiday."
              : "This store is offline right now.",
            { opensAt: availability.opensAt },
          );
        }
        if (!scheduledForDate) {
          const opensLabel = formatYerevanTime(availability.opensAt);
          throw new ApiError(
            409,
            "STORE_CLOSED",
            opensLabel
              ? `This store is closed. Opens at ${opensLabel} — schedule your order instead.`
              : "This store is closed right now. Please try again later.",
            { opensAt: availability.opensAt, opensAtLabel: opensLabel },
          );
        }
        const slot = resolveScheduledSlot(input.scheduledFor!, operatingHours);
        if (!slot.ok) {
          const messages: Record<string, string> = {
            INVALID_SCHEDULE: "The scheduled time is invalid.",
            SCHEDULE_TOO_SOON: "Scheduled orders need at least 15 minutes of lead time.",
            SCHEDULE_TOO_FAR: "Scheduled orders can be placed at most 7 days ahead.",
            OUTSIDE_OPENING_HOURS: "The scheduled time falls outside the store's opening hours.",
          };
          throw new ApiError(422, slot.reason, messages[slot.reason] ?? "Invalid schedule.");
        }
        if (paymentMethod !== "CARD") {
          throw new ApiError(
            422,
            "SCHEDULED_REQUIRES_CARD",
            "Scheduled orders for closed stores require card payment.",
          );
        }
      } else if (scheduledForDate) {
        const slot = resolveScheduledSlot(input.scheduledFor!, operatingHours);
        if (!slot.ok) {
          throw new ApiError(
            422,
            slot.reason === "OUTSIDE_OPENING_HOURS" ? "OUTSIDE_OPENING_HOURS" : "INVALID_SCHEDULE",
            "The scheduled time falls outside the store's opening hours.",
          );
        }
      }
      if (quote.merchantBranchId) {
        const branch = await tx.merchantBranch.findFirst({
          where: {
            id: quote.merchantBranchId,
            merchantId: quote.merchantId,
            isActive: true,
          },
          select: { id: true },
        });
        if (!branch) {
          throw new ApiError(
            409,
            "BRANCH_UNAVAILABLE",
            "The selected store branch is no longer available.",
          );
        }
      }
      const currentItems = await tx.catalogItem.findMany({
        where: {
          id: { in: quote.items.map((item) => item.menuItemId) },
          isInStock: true,
          section: { merchantId: quote.merchantId },
        },
        select: {
          id: true,
          name: true,
          priceAmd: true,
          requiresPrescription: true,
          optionGroups: {
            select: {
              id: true,
              options: {
                where: { isAvailable: true },
                select: { id: true, priceDeltaAmd: true },
              },
            },
          },
        },
      });
      if (currentItems.length !== new Set(quote.items.map((item) => item.menuItemId)).size) {
        throw new ApiError(409, "ITEM_UNAVAILABLE", "One or more selected items are no longer available.");
      }
      const currentItemsById = new Map(currentItems.map((item) => [item.id, item]));
      if (quote.items.some((item) => {
        const current = currentItemsById.get(item.menuItemId);
        if (!current || current.name !== item.itemName) return true;
        let selectedOptionTotal = 0;
        for (const group of item.selectedOptions) {
          const currentGroup = current.optionGroups.find(
            (candidate) => candidate.id === group.groupId,
          );
          if (!currentGroup) return true;
          for (const selectedOption of group.options) {
            const currentOption = currentGroup.options.find(
              (candidate) => candidate.id === selectedOption.id,
            );
            if (
              !currentOption ||
              currentOption.priceDeltaAmd !== selectedOption.priceAmd
            ) {
              return true;
            }
            selectedOptionTotal += currentOption.priceDeltaAmd;
          }
        }
        return (
          current.priceAmd + selectedOptionTotal !== item.unitPriceAmd ||
          current.requiresPrescription !== item.requiresPrescription
        );
      })) {
        throw new ApiError(409, "QUOTE_CHANGED", "The store changed. Recalculate the checkout quote.");
      }
      const createdOrder = await tx.order.create({
        data: {
          customerId: request.user.sub,
          merchantId: quote.merchantId,
          merchantBranchId: quote.merchantBranchId,
          type: quote.type,
          serviceTier: serviceTierForOrder(quote.type),
          status: "REQUESTED",
          storeStatus: StoreOrderStatus.PENDING,
          pickupLabel: quote.pickupLabel,
          pickupLatitude: quote.pickupLatitude,
          pickupLongitude: quote.pickupLongitude,
          dropoffLabel: quote.deliveryAddress,
          dropoffLatitude: quote.deliveryLocation.lat,
          dropoffLongitude: quote.deliveryLocation.lng,
          fareAmd: quote.totalAmd,
          paymentMethod,
          scheduledFor: scheduledForDate,
          acceptDeadlineAt:
            paymentMethod === "CARD"
              ? merchantAcceptanceDeadline(scheduledForDate)
              : null,
          coinRedemptionAmd: quote.coinRedemptionAmd,
          welcomeDiscountAmd: quote.welcomeDiscountAmd,
          promoDiscountAmd: quote.promoDiscountAmd,
          promoCodeId: quote.promoCodeId,
          deliveryFeeAmd: quote.deliveryFeeAmd,
          serviceFeeAmd: quote.serviceFeeAmd,
          deliveryDetails: {
            dispatchCapacity: quote.dispatchCapacity,
            capacityMetrics: quote.capacityMetrics,
            baseDeliveryFeeAmd: quote.baseDeliveryFeeAmd,
          } satisfies Prisma.InputJsonObject,
          pricingReceipt: quote.pricingReceipt as Prisma.InputJsonValue,
          ...(input.specialInstructions
            ? { notes: input.specialInstructions }
            : {}),
          items: {
            create: quote.items.map((item) => ({
              catalogItemId: item.menuItemId,
              itemName: item.itemName,
              quantity: item.quantity,
              unitPriceAmd: item.unitPriceAmd,
              selectedOptions: item.selectedOptions as Prisma.InputJsonValue,
            })),
          },
        },
        select: {
          id: true,
          type: true,
          status: true,
          storeStatus: true,
          isOnHold: true,
          fareAmd: true,
          paymentMethod: true,
          scheduledFor: true,
          acceptDeadlineAt: true,
          dropoffLabel: true,
          dropoffLatitude: true,
          dropoffLongitude: true,
          pickupLabel: true,
          pickupLatitude: true,
          pickupLongitude: true,
          createdAt: true,
          updatedAt: true,
          pickupVerifiedAt: true,
          pricingReceipt: true,
          fiscalReceipt: {
            select: {
              kind: true,
              receiptReference: true,
              currency: true,
              payload: true,
              qrData: true,
              stateDutyBaseAmd: true,
              stateDutyFeeAmd: true,
              platformCommissionAmd: true,
              issuedAt: true,
              externalProvider: true,
            },
          },
          deliveryDetails: true,
          items: {
            select: {
              itemName: true,
              quantity: true,
              unitPriceAmd: true,
              availability: true,
            },
          },
          itemRefunds: {
            select: { orderItemId: true, amountAmd: true, status: true },
            orderBy: { createdAt: "asc" },
          },
          driver: {
            select: {
              latitude: true,
              longitude: true,
              vehicleType: true,
              vehicleMake: true,
              vehicleModel: true,
              vehicleYear: true,
              vehicleColor: true,
              vehicleRegistration: true,
              rating: true,
              activeFleetVehicle: {
                select: {
                  makeModel: true,
                  color: true,
                  plateNumber: true,
                  vehicleClass: true,
                },
              },
              fleetAssignment: {
                select: {
                  fleetPartner: { select: { name: true } },
                },
              },
              user: {
                select: { firstName: true, lastName: true, phone: true },
              },
            },
          },
          merchant: {
            select: {
              businessName: true,
              category: true,
              imageUrl: true,
              latitude: true,
              longitude: true,
              user: { select: { phone: true } },
            },
          },
        },
      });
      if (quote.welcomeDiscountAmd > 0) {
        await claimWelcomePromotionIdentity(tx, request.user.sub, installId);
      }
      await redeemVonixCoins(tx, {
        userId: request.user.sub,
        orderId: createdOrder.id,
        amountAmd: quote.coinRedemptionAmd,
        now: new Date(),
      });
      if (quote.promoCodeId && quote.promoDiscountAmd > 0) {
        const promo = await tx.promoCode.findUnique({
          where: { id: quote.promoCodeId },
          select: { maxUses: true, maxUsesPerUser: true },
        });
        await redeemPromoForOrder(tx, {
          promoId: quote.promoCodeId,
          userId: request.user.sub,
          orderId: createdOrder.id,
          maxUses: promo?.maxUses ?? null,
          maxUsesPerUser: promo?.maxUsesPerUser ?? null,
          installId,
          discountAmd: quote.promoDiscountAmd,
          subtotalAmd: quote.itemSubtotalAmd,
        });
      }
      return createdOrder;
    });
    // Campaign attribution: the app echoes the last-clicked campaign id so
    // SPONSORED/HEADER placements get real attributed-order counters.
    const campaignId = request.headers["x-vonix-campaign-id"];
    if (typeof campaignId === "string" && campaignId.length >= 4 && campaignId.length <= 128) {
      await prisma.announcement
        .update({
          where: { id: campaignId },
          data: { attributedOrdersCount: { increment: 1 } },
        })
        .catch(() => undefined);
    }
    await publishOrderStatus(order.id, order.status, order.updatedAt, order.storeStatus ?? undefined);
    wakeOrderRequestScans();
    return reply.code(201).send({
      id: order.id,
      orderNumber: publicOrderNumber({ ...order, sectorSequence: await sectorSequenceForOrder(order) }),
      status: orderStatusForClient(order),
      ...(order.type === OrderType.RIDE
        ? { serviceType: "taxi" }
        : order.type === OrderType.EXPRESS_MOPED
          ? { serviceType: "moped" }
          : order.type === OrderType.CARGO
            ? { serviceType: "cargo" }
            : {}),
      restaurantName: order.merchant?.businessName ?? order.pickupLabel,
      storeCategory: foodStoreCategory(order.merchant?.category),
      ...(order.merchant?.imageUrl
        ? { merchantImageUrl: order.merchant.imageUrl }
        : {}),
      ...(order.merchant?.user.phone
        ? { merchantPhone: order.merchant.user.phone }
        : {}),
      deliveryAddress: order.dropoffLabel,
      totalAmd: order.fareAmd,
      paymentMethod: order.paymentMethod,
      scheduledFor: order.scheduledFor?.toISOString() ?? null,
      acceptDeadlineAt: order.acceptDeadlineAt?.toISOString() ?? null,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      trackingStage: foodTrackingStage(order),
      isOnHold: order.isOnHold,
      ...(order.fiscalReceipt ? { fiscalReceipt: order.fiscalReceipt } : {}),
      ...(typeof order.deliveryDetails === "object" &&
      order.deliveryDetails !== null &&
      !Array.isArray(order.deliveryDetails) &&
      typeof order.deliveryDetails.notes === "string"
        ? { notes: order.deliveryDetails.notes }
        : {}),
      receiptLines: publicReceiptLines(order.pricingReceipt),
      pickupLocation: {
        lat: Number(order.pickupLatitude),
        lng: Number(order.pickupLongitude),
      },
      dropoffLocation: {
        lat: Number(order.dropoffLatitude),
        lng: Number(order.dropoffLongitude),
      },
      ...(order.driver &&
      order.driver.latitude !== null &&
      order.driver.longitude !== null
        ? {
            courierLocation: {
              lat: Number(order.driver.latitude),
              lng: Number(order.driver.longitude),
            },
          }
        : {}),
      ...(order.driver
        ? {
            courierProfile: {
              fullName: `${order.driver.user.firstName} ${order.driver.user.lastName}`.trim(),
              phone: order.driver.user.phone ?? null,
              rating: Number(order.driver.rating),
              vehicleType: order.driver.vehicleType,
              vehicleMake: order.driver.vehicleMake,
              vehicleModel: order.driver.vehicleModel,
              vehicleYear: order.driver.vehicleYear,
              vehicleColor:
                order.driver.activeFleetVehicle?.color ?? order.driver.vehicleColor,
              vehicleMakeModel:
                order.driver.activeFleetVehicle?.makeModel ??
                ([
                  order.driver.vehicleYear,
                  order.driver.vehicleMake,
                  order.driver.vehicleModel,
                ]
                  .filter((v) => v != null && String(v).trim() !== "")
                  .join(" ") || null),
              vehicleClass:
                order.driver.activeFleetVehicle?.vehicleClass ?? null,
              plateNumber:
                order.driver.activeFleetVehicle?.plateNumber ?? order.driver.vehicleRegistration,
              fleetCompanyName: order.driver.fleetAssignment?.fleetPartner.name ?? null,
              driverPhoto: null,
              vehicleRegistration: order.driver.vehicleRegistration,
            },
          }
        : {}),
      items: order.items.map((item) => ({
        name: item.itemName,
        quantity: item.quantity,
        unitPriceAmd: item.unitPriceAmd,
        availability: item.availability,
      })),
      itemRefunds: order.itemRefunds,
      pendingRefundAmd: order.itemRefunds
        .filter((refund) => refund.status === "PENDING_PROVIDER")
        .reduce((sum, refund) => sum + refund.amountAmd, 0),
    });
  });

  app.get("/orders/:orderId", { preHandler: app.authenticate }, async (request) => {
    const { orderId } = orderIdParams.parse(request.params);
    const order = await prisma.order.findFirst({
      where: { id: orderId, customerId: request.user.sub },
      select: {
        id: true,
        type: true,
        status: true,
        storeStatus: true,
        isOnHold: true,
        isQueued: true,
        chainRoutes: true,
        fareAmd: true,
        paymentMethod: true,
        scheduledFor: true,
        acceptDeadlineAt: true,
        dropoffLabel: true,
        dropoffLatitude: true,
        dropoffLongitude: true,
        pickupLabel: true,
        pickupLatitude: true,
        pickupLongitude: true,
        createdAt: true,
        updatedAt: true,
        pickupVerifiedAt: true,
        pricingReceipt: true,
        fiscalReceipt: {
          select: {
            kind: true,
            receiptReference: true,
            currency: true,
            payload: true,
            qrData: true,
            stateDutyBaseAmd: true,
            stateDutyFeeAmd: true,
            platformCommissionAmd: true,
            issuedAt: true,
            externalProvider: true,
          },
        },
        deliveryDetails: true,
        items: {
          select: {
            id: true,
            itemName: true,
            quantity: true,
            unitPriceAmd: true,
            availability: true,
          },
        },
        itemRefunds: {
          select: { orderItemId: true, amountAmd: true, status: true },
          orderBy: { createdAt: "asc" },
        },
        driver: {
          select: {
            id: true,
            latitude: true,
            longitude: true,
            vehicleType: true,
            vehicleMake: true,
            vehicleModel: true,
            vehicleYear: true,
            vehicleColor: true,
            vehicleRegistration: true,
            rating: true,
            activeFleetVehicle: {
              select: {
                makeModel: true,
                color: true,
                plateNumber: true,
                vehicleClass: true,
              },
            },
            fleetAssignment: {
              select: {
                fleetPartner: { select: { name: true } },
              },
            },
            user: {
              select: { firstName: true, lastName: true, phone: true },
            },
          },
        },
        merchant: {
          select: {
            businessName: true,
            category: true,
            imageUrl: true,
            latitude: true,
            longitude: true,
            user: { select: { phone: true } },
          },
        },
      },
    });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    const estimate =
      order.status === "IN_TRANSIT"
        ? await getOrderDeliveryEstimate(order.id)
        : {};
    let queuedEta: { etaAt?: string } = {};
    const chainRoutes = order.chainRoutes;
    if (
      order.isQueued &&
      order.driver &&
      chainRoutes !== null &&
      typeof chainRoutes === "object" &&
      !Array.isArray(chainRoutes) &&
      typeof chainRoutes.currentTripEtaSeconds === "number" &&
      typeof chainRoutes.approachEtaSeconds === "number"
    ) {
      try {
        const activeOrder = await prisma.order.findFirst({
          where: {
            driverProfileId: order.driver.id,
            isQueued: false,
            status: { in: [OrderStatus.PICKED_UP, OrderStatus.IN_TRANSIT] },
          },
          select: { id: true },
        });
        const activeEstimate = activeOrder
          ? await getOrderDeliveryEstimate(activeOrder.id)
          : {};
        const activeEtaSeconds = activeEstimate.etaAt
          ? Math.max(
              0,
              Math.ceil((Date.parse(activeEstimate.etaAt) - Date.now()) / 1_000),
            )
          : chainRoutes.currentTripEtaSeconds;
        const [queuedDeliveryEtaSeconds] = await getRoadEtaSeconds(
          {
            lat: Number(order.pickupLatitude),
            lng: Number(order.pickupLongitude),
          },
          [{
            lat: Number(order.dropoffLatitude),
            lng: Number(order.dropoffLongitude),
          }],
        );
        if (queuedDeliveryEtaSeconds === undefined) {
          throw new Error("OSRM returned no ETA for the queued delivery.");
        }
        queuedEta = {
          etaAt: new Date(
            Date.now() +
              (activeEtaSeconds +
                chainRoutes.approachEtaSeconds +
                Math.ceil(queuedDeliveryEtaSeconds)) *
                1_000,
          ).toISOString(),
        };
      } catch (error) {
        request.log.warn(
          {
            orderId: order.id,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
          "Could not refresh the queued delivery ETA.",
        );
      }
    }
    return {
      id: order.id,
      orderNumber: publicOrderNumber({ ...order, sectorSequence: await sectorSequenceForOrder(order) }),
      status: orderStatusForClient(order),
      ...(order.type === OrderType.RIDE
        ? { serviceType: "taxi" }
        : order.type === OrderType.EXPRESS_MOPED
          ? { serviceType: "moped" }
          : order.type === OrderType.CARGO
            ? { serviceType: "cargo" }
            : {}),
      restaurantName: order.merchant?.businessName ?? order.pickupLabel,
      storeCategory: foodStoreCategory(order.merchant?.category),
      ...(order.merchant?.imageUrl
        ? { merchantImageUrl: order.merchant.imageUrl }
        : {}),
      ...(order.merchant?.user.phone
        ? { merchantPhone: order.merchant.user.phone }
        : {}),
      deliveryAddress: order.dropoffLabel,
      totalAmd: order.fareAmd,
      paymentMethod: order.paymentMethod,
      scheduledFor: order.scheduledFor?.toISOString() ?? null,
      acceptDeadlineAt: order.acceptDeadlineAt?.toISOString() ?? null,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      trackingStage: foodTrackingStage(order),
      isOnHold: order.isOnHold,
      ...(typeof order.deliveryDetails === "object" &&
      order.deliveryDetails !== null &&
      !Array.isArray(order.deliveryDetails) &&
      typeof order.deliveryDetails.notes === "string"
        ? { notes: order.deliveryDetails.notes }
        : {}),
      receiptLines: publicReceiptLines(order.pricingReceipt),
      pickupLocation: {
        lat: Number(order.pickupLatitude),
        lng: Number(order.pickupLongitude),
      },
      dropoffLocation: {
        lat: Number(order.dropoffLatitude),
        lng: Number(order.dropoffLongitude),
      },
      ...(order.driver &&
      order.driver.latitude !== null &&
      order.driver.longitude !== null
        ? {
            courierLocation: {
              lat: Number(order.driver.latitude),
              lng: Number(order.driver.longitude),
            },
          }
        : {}),
      ...(order.driver?.user.phone &&
      !["DELIVERED", "COMPLETED", "CANCELLED"].includes(order.status)
        ? { courierPhone: order.driver.user.phone }
        : {}),
      ...(order.driver
        ? {
            courierProfile: {
              fullName: `${order.driver.user.firstName} ${order.driver.user.lastName}`.trim(),
              phone: order.driver.user.phone ?? null,
              rating: Number(order.driver.rating),
              vehicleType: order.driver.vehicleType,
              vehicleMake: order.driver.vehicleMake,
              vehicleModel: order.driver.vehicleModel,
              vehicleYear: order.driver.vehicleYear,
              vehicleColor:
                order.driver.activeFleetVehicle?.color ?? order.driver.vehicleColor,
              vehicleMakeModel:
                order.driver.activeFleetVehicle?.makeModel ??
                ([
                  order.driver.vehicleYear,
                  order.driver.vehicleMake,
                  order.driver.vehicleModel,
                ]
                  .filter((v) => v != null && String(v).trim() !== "")
                  .join(" ") || null),
              vehicleClass:
                order.driver.activeFleetVehicle?.vehicleClass ?? null,
              plateNumber:
                order.driver.activeFleetVehicle?.plateNumber ?? order.driver.vehicleRegistration,
              fleetCompanyName: order.driver.fleetAssignment?.fleetPartner.name ?? null,
              driverPhoto: null,
              vehicleRegistration: order.driver.vehicleRegistration,
            },
          }
        : {}),
      items: order.items.map((item) => ({
        id: item.id,
        name: item.itemName,
        quantity: item.quantity,
        unitPriceAmd: item.unitPriceAmd,
        availability: item.availability,
      })),
      itemRefunds: order.itemRefunds,
      pendingRefundAmd: order.itemRefunds
        .filter((refund) => refund.status === "PENDING_PROVIDER")
        .reduce((sum, refund) => sum + refund.amountAmd, 0),
      ...(order.isQueued && order.driver
        ? {
            trackingMessage: `Courier ${`${order.driver.user.firstName} ${order.driver.user.lastName}`.trim()} is dropping off a nearby order first`,
          }
        : order.pickupVerifiedAt
        ? { trackingMessage: "Courier verified and collected your order from the venue" }
        : {}),
      ...estimate,
      ...queuedEta,
    };
  });
};
