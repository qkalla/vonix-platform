import { haversineDistanceKm } from "./merchantBranchRouting.js";
import { detectYerevanDistrict } from "./yerevanDistricts.js";

/**
 * Concentric-circle delivery pricing for merchant (food/grocery/pharmacy)
 * orders. Distance is measured branch → customer as the crow flies; the
 * ring schedule is intentionally cheaper than aggregator benchmarks
 * (Yandex Eats / Glovo start ~500–700 AMD for short hops).
 */
export const DELIVERY_RINGS = [
  { maxKm: 2.0, feeAmd: 390, label: "Ring 1" },
  { maxKm: 4.0, feeAmd: 590, label: "Ring 2" },
  { maxKm: 6.5, feeAmd: 790, label: "Ring 3" },
  { maxKm: Number.POSITIVE_INFINITY, feeAmd: 990, label: "Ring 4" },
] as const;

/** Small per-district modifiers (AMD) — premium/remote districts cost slightly more. */
const DISTRICT_MODIFIERS: Record<string, number> = {
  Avan: 50,
  Nubarashen: 50,
  Davtashen: 30,
};

export function deliveryFeeForDistanceKm(distanceKm: number): number {
  const ring = DELIVERY_RINGS.find((r) => distanceKm <= r.maxKm) ?? DELIVERY_RINGS[DELIVERY_RINGS.length - 1]!;
  return ring.feeAmd;
}

export function merchantDeliveryFeeAmd(input: {
  branchLat: number;
  branchLng: number;
  customerLat: number;
  customerLng: number;
}): { feeAmd: number; distanceKm: number; ringLabel: string; district: string | null } {
  const distanceKm = haversineDistanceKm(
    { lat: input.branchLat, lng: input.branchLng },
    { lat: input.customerLat, lng: input.customerLng },
  );
  const base = deliveryFeeForDistanceKm(distanceKm);
  const district = detectYerevanDistrict(input.branchLat, input.branchLng);
  const modifier = district ? (DISTRICT_MODIFIERS[district] ?? 0) : 0;
  const ring = DELIVERY_RINGS.find((r) => distanceKm <= r.maxKm) ?? DELIVERY_RINGS[DELIVERY_RINGS.length - 1]!;
  return {
    feeAmd: Math.max(0, base + modifier),
    distanceKm,
    ringLabel: ring.label,
    district,
  };
}
