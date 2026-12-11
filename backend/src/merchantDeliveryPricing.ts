import { DeliveryVertical, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { detectYerevanDistrict } from "./yerevanDistricts.js";
import { assertPointsInActiveServiceRegions } from "./geo/serviceAreas.js";

export const DELIVERY_RINGS = [
  { maxKm: 2.0, feeAmd: 390, label: "Ring 1" },
  { maxKm: 4.0, feeAmd: 590, label: "Ring 2" },
  { maxKm: 6.5, feeAmd: 790, label: "Ring 3" },
  { maxKm: Number.POSITIVE_INFINITY, feeAmd: 990, label: "Ring 4" },
] as const;

const DISTRICT_MODIFIERS: Record<string, number> = {
  Avan: 50,
  Nubarashen: 50,
  Davtashen: 30,
};

export function deliveryFeeForDistanceKm(distanceKm: number): number {
  const ring = DELIVERY_RINGS.find((candidate) => distanceKm <= candidate.maxKm);
  return ring?.feeAmd ?? DELIVERY_RINGS[DELIVERY_RINGS.length - 1]!.feeAmd;
}

export function merchantDeliveryFeeAmd(input: {
  branchLat: number;
  branchLng: number;
  customerLat: number;
  customerLng: number;
}): {
  feeAmd: number;
  distanceKm: number;
  ringLabel: string;
  district: string | null;
} {
  const distanceKm = haversineDistanceKm(
    { lat: input.branchLat, lng: input.branchLng },
    { lat: input.customerLat, lng: input.customerLng },
  );
  const ring =
    DELIVERY_RINGS.find((candidate) => distanceKm <= candidate.maxKm) ??
    DELIVERY_RINGS[DELIVERY_RINGS.length - 1]!;
  const district = detectYerevanDistrict(input.branchLat, input.branchLng);
  const modifier = district ? (DISTRICT_MODIFIERS[district] ?? 0) : 0;

  return {
    feeAmd: Math.max(0, ring.feeAmd + modifier),
    distanceKm,
    ringLabel: ring.label,
    district,
  };
}

export const DELIVERY_VERTICALS = [
  DeliveryVertical.RESTAURANT,
  DeliveryVertical.MARKET,
  DeliveryVertical.PHARMACY,
  DeliveryVertical.SHOP,
  DeliveryVertical.BEAUTY,
] as const;

const positionSchema = z.tuple([
  z.number().finite().min(-180).max(180),
  z.number().finite().min(-90).max(90),
]);

const ringSchema = z
  .array(positionSchema)
  .min(4)
  .max(1_000)
  .refine((ring) => {
    const first = ring[0];
    const last = ring[ring.length - 1];
    return first?.[0] === last?.[0] && first?.[1] === last?.[1];
  }, "Polygon rings must be closed.");

export const deliveryPolygonSchema = z
  .object({
    type: z.literal("Polygon"),
    coordinates: z.array(ringSchema).min(1).max(20),
  })
  .strict();

const pricingFields = {
  baseFeeAmd: z.number().int().min(0).max(100_000),
  includedKm: z.number().finite().min(0).max(500),
  perKmAmd: z.number().int().min(0).max(100_000),
  minOrderAmd: z.number().int().min(0).max(10_000_000),
  freeDeliveryThresholdAmd: z.number().int().min(0).max(10_000_000).nullable(),
  surgeMultiplier: z.number().finite().min(1).max(5),
  maxDeliveryKm: z.number().finite().gt(0).max(500),
};

export const deliveryPricingRuleSchema = z.object(pricingFields).strict();

export const deliveryZoneSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    isActive: z.boolean().optional(),
    polygon: deliveryPolygonSchema,
    serviceTypes: z.array(z.enum(DELIVERY_VERTICALS)).min(1).max(5),
    ...pricingFields,
    priority: z.number().int().min(0).max(10_000).optional(),
  })
  .strict();

export const deliveryZonePatchSchema = deliveryZoneSchema
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, "Provide at least one field.");

export const deliveryPricingRulePatchSchema = deliveryPricingRuleSchema
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, "Provide at least one field.");

export const DEFAULT_DELIVERY_PRICING_RULE = {
  baseFeeAmd: 500,
  includedKm: 2,
  perKmAmd: 150,
  minOrderAmd: 0,
  freeDeliveryThresholdAmd: null,
  surgeMultiplier: 1,
  maxDeliveryKm: 25,
} as const;

export type MerchantDeliveryOverrides = {
  deliveryFeeOverrideAmd: number | null;
  deliveryFreeThresholdAmd: number | null;
  deliveryPromoFeeAmd: number | null;
};

export type DeliveryPrice = {
  deliveryFeeAmd: number;
  distanceKm: number;
  zoneName: string;
  etaMinutes: number;
  minOrderAmd: number;
  currency: "AMD";
  pricingSource: "zone" | "default";
};

export type DeliveryPoint = { lat: number; lng: number };
type Polygon = z.infer<typeof deliveryPolygonSchema>;
type PricingRule = z.infer<typeof deliveryPricingRuleSchema>;

function containsPoint(polygon: Polygon, point: DeliveryPoint): boolean {
  const insideRing = (ring: Polygon["coordinates"][number]) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x1, y1] = ring[i]!;
      const [x2, y2] = ring[j]!;
      const intersects =
        y1 > point.lat !== y2 > point.lat &&
        point.lng < ((x2 - x1) * (point.lat - y1)) / (y2 - y1) + x1;
      if (intersects) inside = !inside;
    }
    return inside;
  };

  if (!insideRing(polygon.coordinates[0]!)) return false;
  return !polygon.coordinates.slice(1).some(insideRing);
}

export function deliveryZoneContainsPoint(
  polygon: unknown,
  point: DeliveryPoint,
): boolean {
  const parsed = deliveryPolygonSchema.safeParse(polygon);
  return parsed.success && containsPoint(parsed.data, point);
}

function distanceFee(rule: PricingRule, distanceKm: number): number {
  const raw =
    (rule.baseFeeAmd +
      Math.max(0, distanceKm - rule.includedKm) * rule.perKmAmd) *
    rule.surgeMultiplier;
  return Math.round(raw / 50) * 50;
}

export async function getDefaultDeliveryPricingRule(
  db: PrismaClient,
): Promise<PricingRule> {
  const rule = await db.deliveryPricingRule.findUnique({
    where: { id: "default" },
  });
  if (!rule) return DEFAULT_DELIVERY_PRICING_RULE;
  return {
    baseFeeAmd: rule.baseFeeAmd,
    includedKm: Number(rule.includedKm),
    perKmAmd: rule.perKmAmd,
    minOrderAmd: rule.minOrderAmd,
    freeDeliveryThresholdAmd: rule.freeDeliveryThresholdAmd,
    surgeMultiplier: Number(rule.surgeMultiplier),
    maxDeliveryKm: Number(rule.maxDeliveryKm),
  };
}

export async function calculateMerchantDeliveryPrice(
  db: PrismaClient,
  input: {
    vertical: DeliveryVertical;
    store: DeliveryPoint;
    customer: DeliveryPoint;
    distanceKm: number;
    etaMinutes?: number;
    subtotalAmd: number;
    merchant: MerchantDeliveryOverrides;
  },
): Promise<DeliveryPrice> {
  assertPointsInActiveServiceRegions([input.store, input.customer]);
  const distanceKm = Number.isFinite(input.distanceKm)
    ? Math.max(0, input.distanceKm)
    : haversineDistanceKm(input.store, input.customer) * 1.32;
  const [defaultRule, zones] = await Promise.all([
    getDefaultDeliveryPricingRule(db),
    db.deliveryZone.findMany({
      where: {
        isActive: true,
        serviceTypes: { has: input.vertical },
      },
      orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
      take: 250,
    }),
  ]);

  const zone = zones.find((candidate) => {
    const polygon = deliveryPolygonSchema.safeParse(candidate.polygon);
    if (!polygon.success || distanceKm > Number(candidate.maxDeliveryKm)) {
      return false;
    }
    return (
      containsPoint(polygon.data, input.store) ||
      containsPoint(polygon.data, input.customer)
    );
  });
  const pricingSource = zone ? "zone" : "default";
  const rule: PricingRule = zone
    ? {
        baseFeeAmd: zone.baseFeeAmd,
        includedKm: Number(zone.includedKm),
        perKmAmd: zone.perKmAmd,
        minOrderAmd: zone.minOrderAmd,
        freeDeliveryThresholdAmd: zone.freeDeliveryThresholdAmd,
        surgeMultiplier: Number(zone.surgeMultiplier),
        maxDeliveryKm: Number(zone.maxDeliveryKm),
      }
    : defaultRule;

  let deliveryFeeAmd = distanceFee(rule, distanceKm);
  if (input.merchant.deliveryFeeOverrideAmd !== null) {
    deliveryFeeAmd = input.merchant.deliveryFeeOverrideAmd;
  }
  if (input.merchant.deliveryPromoFeeAmd !== null) {
    deliveryFeeAmd = input.merchant.deliveryPromoFeeAmd;
  }
  const freeThresholdAmd =
    input.merchant.deliveryFreeThresholdAmd ??
    rule.freeDeliveryThresholdAmd;
  if (
    freeThresholdAmd !== null &&
    input.subtotalAmd >= freeThresholdAmd
  ) {
    deliveryFeeAmd = 0;
  }

  return {
    deliveryFeeAmd,
    distanceKm,
    zoneName: zone?.name ?? "Distance rate",
    etaMinutes:
      input.etaMinutes !== undefined
        ? Math.max(1, Math.ceil(input.etaMinutes))
        : Math.max(1, Math.ceil((distanceKm / 20) * 60) + 3),
    minOrderAmd: rule.minOrderAmd,
    currency: "AMD",
    pricingSource,
  };
}

export function haversineDistanceKm(
  a: DeliveryPoint,
  b: DeliveryPoint,
): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(b.lat - a.lat);
  const longitudeDelta = toRadians(b.lng - a.lng);
  const value =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(toRadians(a.lat)) *
      Math.cos(toRadians(b.lat)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 6_371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

/**
 * Branch-level delivery-zone gate shared by the storefront list/detail and the
 * checkout quote so a deliverable store can never pass the storefront but fail
 * at checkout. Returns whether the branch delivers to `point` and, when not,
 * the reason plus the formatted next-open label.
 */
export type BranchDeliveryGate = {
  deliversToAddress: boolean;
  deliveryBlockedReason: "OUT_OF_DELIVERY_ZONE" | "STORE_CLOSED" | null;
};

export type BranchDeliveryZone = {
  latitude: number | string | { toNumber(): number };
  longitude: number | string | { toNumber(): number };
  deliveryRadiusKm?: number | string | { toNumber(): number } | null | undefined;
  deliveryZonePolygon?: unknown;
};

const DEFAULT_BRANCH_DELIVERY_RADIUS_KM = 5;

function toNum(value: unknown, fallback = 0): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  if (value && typeof value === "object" && "toNumber" in value) {
    try {
      const parsed = (value as { toNumber(): number }).toNumber();
      return Number.isFinite(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

/**
 * True when `point` is inside the branch delivery coverage: the GeoJSON
 * polygon (when present) OR within `deliveryRadiusKm` of the branch. A polygon
 * is authoritative when set; the radius is the fallback.
 */
export function branchDeliversToPoint(
  branch: BranchDeliveryZone,
  point: DeliveryPoint,
): boolean {
  if (branch.deliveryZonePolygon) {
    const parsed = deliveryPolygonSchema.safeParse(branch.deliveryZonePolygon);
    if (parsed.success) return containsPoint(parsed.data, point);
  }
  const branchPoint: DeliveryPoint = {
    lat: toNum(branch.latitude),
    lng: toNum(branch.longitude),
  };
  const radiusKm = toNum(branch.deliveryRadiusKm, DEFAULT_BRANCH_DELIVERY_RADIUS_KM);
  const effectiveRadius = radiusKm > 0 ? radiusKm : DEFAULT_BRANCH_DELIVERY_RADIUS_KM;
  return haversineDistanceKm(branchPoint, point) <= effectiveRadius;
}

/**
 * Human-readable "Opens today at HH:MM" / "Opens tomorrow at HH:MM" label for
 * a Yerevan-local opening time. Never returns a raw ISO timestamp.
 */
export function formatOpensAtLocal(
  opensAt: Date | string | null | undefined,
  now: Date = new Date(),
): string | null {
  if (!opensAt) return null;
  const target = typeof opensAt === "string" ? new Date(opensAt) : opensAt;
  if (!Number.isFinite(target.getTime())) return null;
  const tz = "Asia/Yerevan";
  const targetDay = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(target);
  const todayDay = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const tomorrowDay = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(tomorrow);
  const timeLabel = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(target);
  if (targetDay === todayDay) return `Opens today at ${timeLabel}`;
  if (targetDay === tomorrowDay) return `Opens tomorrow at ${timeLabel}`;
  const dateLabel = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    weekday: "short",
    day: "2-digit",
    month: "short",
  }).format(target);
  return `Opens ${dateLabel} at ${timeLabel}`;
}
