import { getApiBaseUrl } from "@/config";
import type { PartnerRole } from "@/services/partnerOnboarding";

export type PartnerBenchmark = {
  avgTripFareAmd?: number | null;
  avgOrderValueAmd?: number | null;
  tripsPerWeek?: number | null;
  ordersPerWeek?: number | null;
  launchCommissionPercent?: number;
};

export type PartnerBenchmarks = Partial<Record<PartnerRole, PartnerBenchmark>>;

const ROLE_TO_KEY: Record<PartnerRole, string> = {
  ride_driver: "ride_driver",
  cargo_driver: "cargo_driver",
  moped_courier: "moped_courier",
  restaurant: "restaurant",
  retail_shop: "retail_shop",
  grocery_store: "grocery_store",
  fleet: "fleet",
};

/** Public earning benchmarks for the role selector; null when unavailable. */
export async function fetchPartnerBenchmarks(): Promise<PartnerBenchmarks | null> {
  try {
    const response = await fetch(`${getApiBaseUrl("Partner benchmarks")}/v1/partner/benchmarks`, {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      benchmarks?: Record<string, PartnerBenchmark>;
    };
    if (!data?.benchmarks || typeof data.benchmarks !== "object") return null;
    const result: PartnerBenchmarks = {};
    for (const [role, key] of Object.entries(ROLE_TO_KEY) as [
      PartnerRole,
      string,
    ][]) {
      const entry = data.benchmarks[key];
      if (entry && typeof entry === "object") result[role] = entry;
    }
    return result;
  } catch {
    return null;
  }
}
