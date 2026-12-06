import type { Prisma } from "@prisma/client";
import { storeAvailability } from "./storeHours.js";
import { haversineDistanceKm, type MerchantCoordinate } from "./merchantBranchRouting.js";

export type BranchHoursLike = {
  operatingHours?: Prisma.JsonValue | Record<string, unknown> | null;
  openStatus?: string | null;
  isActive?: boolean;
};

export type BranchLike = MerchantCoordinate & BranchHoursLike & {
  id?: string | null;
  name?: string | null;
  itemAvailability?: Prisma.JsonValue | null;
};

const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

function parseHours(raw: unknown): Partial<Record<(typeof DAY_KEYS)[number], { open: string; close: string }>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Partial<Record<(typeof DAY_KEYS)[number], { open: string; close: string }>> = {};
  for (const key of DAY_KEYS) {
    const win = (raw as Record<string, unknown>)[key];
    if (win && typeof win === "object" && !Array.isArray(win)) {
      const open = (win as Record<string, unknown>).open;
      const close = (win as Record<string, unknown>).close;
      if (typeof open === "string" && typeof close === "string") {
        out[key] = { open, close };
      }
    }
  }
  return out;
}

/**
 * Branch-level open check. Branch operatingHours (when configured) override
 * the merchant's store-level schedule; openStatus "busy"/"paused"/"closed"
 * gates the branch even inside its hours.
 */
export function branchOpenNow(
  branch: BranchHoursLike,
  merchant: { acceptsOrders: boolean; storeSettings?: Prisma.JsonValue | null },
  now: Date = new Date(),
): { openNow: boolean; opensAt: string | null } {
  const status = (branch.openStatus ?? "open").toLowerCase();
  if (!merchant.acceptsOrders || branch.isActive === false) {
    return { openNow: false, opensAt: null };
  }
  if (status === "closed" || status === "paused") {
    return { openNow: false, opensAt: null };
  }
  const branchHours = parseHours(branch.operatingHours);
  const hasBranchHours = Object.keys(branchHours).length > 0;
  const source = hasBranchHours
    ? { acceptsOrders: true, storeSettings: { operatingHours: branchHours } as Prisma.JsonValue }
    : { acceptsOrders: merchant.acceptsOrders, storeSettings: merchant.storeSettings ?? null };
  const availability = storeAvailability(source, now);
  return { openNow: availability.openNow, opensAt: availability.opensAt };
}

export type ItemAvailabilityEntry = { available?: boolean; stock?: number | null };

export function itemAvailabilityMap(
  branch: BranchLike,
): Record<string, ItemAvailabilityEntry> {
  const raw = branch.itemAvailability;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as Record<string, ItemAvailabilityEntry>;
}

/**
 * Returns true when the item may be sold at this branch today. Missing
 * entries default to available (branches opt items out explicitly).
 */
export function branchItemAvailable(
  branch: BranchLike,
  catalogItemId: string,
  isInStock: boolean,
): boolean {
  if (!isInStock) return false;
  const entry = itemAvailabilityMap(branch)[catalogItemId];
  if (!entry) return true;
  if (entry.available === false) return false;
  if (typeof entry.stock === "number" && entry.stock <= 0) return false;
  return true;
}

/**
 * Pick the nearest branch that is open right now. Falls back to the
 * nearest branch overall (with its next opening time) when everything is
 * closed so the storefront can still display a quote.
 */
export function selectFulfillmentBranch<T extends BranchLike>(
  destination: { lat: number; lng: number },
  branches: readonly T[],
  merchant: { acceptsOrders: boolean; storeSettings?: Prisma.JsonValue | null },
  preferredBranchId?: string | null,
  now: Date = new Date(),
): { branch: T; distanceKm: number; openNow: boolean; opensAt: string | null; isFallback: boolean } {
  if (!branches.length) {
    throw new Error("At least one active merchant branch is required.");
  }
  const scored = branches.map((branch) => {
    const distanceKm = haversineDistanceKm(destination, {
      lat: Number(branch.latitude),
      lng: Number(branch.longitude),
    });
    const open = branchOpenNow(branch, merchant, now);
    return { branch, distanceKm, openNow: open.openNow, opensAt: open.opensAt };
  });
  const openBranches = scored.filter((s) => s.openNow);
  if (preferredBranchId) {
    const preferred = scored.find((s) => s.branch.id === preferredBranchId);
    if (preferred) {
      return { ...preferred, isFallback: !preferred.openNow };
    }
  }
  const pool = openBranches.length ? openBranches : scored;
  const best = pool.sort((a, b) => a.distanceKm - b.distanceKm)[0];
  if (!best) throw new Error("Merchant branch coordinates must be finite.");
  return { ...best, isFallback: openBranches.length === 0 };
}
